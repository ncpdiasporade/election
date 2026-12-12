import { randomBytes, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { hashPassword, keyedToken, safeEqual, sha256, validPasswordHash, verifyPassword } from './passwords.mjs';
import { schema } from './schema.mjs';
import { candidateRows, cleanText, ElectionError, emailAddress, observerEmails, requireCondition, voterRows } from './validation.mjs';

export { ElectionError, hashPassword, verifyPassword };

const minute = 60_000;
const invitationWindow = 10 * minute;
const workSession = 8 * 60 * minute;
const receiptSession = 15 * minute;
const initialDigest = '0'.repeat(64);
const sessionPattern = /^[a-z0-9_-]{43}$/i;
const receiptPattern = /^[a-z0-9_-]{43}$/i;
const voterUsernamePrefix = 'voter-';
const voterUsernamePattern = /^voter-[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function createElectionStore({ db, transaction, inviteKey, adminEmail, adminPasswordHash, now = Date.now }) {
  const key = Buffer.isBuffer(inviteKey) ? Buffer.from(inviteKey) : Buffer.from(inviteKey ?? '');
  if (key.length < 32) throw new TypeError('Configure an invitation key of at least 32 bytes.');
  if (!validPasswordHash(adminPasswordHash)) throw new TypeError('Configure a valid administrator password hash.');
  const administrator = emailAddress(adminEmail);
  db.exec(schema);

  function latestElection() {
    return db.prepare('SELECT * FROM elections ORDER BY rowid DESC LIMIT 1').get();
  }

  function getElection() {
    const election = latestElection();
    requireCondition(election, 'election_missing', 'Create an election first.');
    return election;
  }

  function count(table, electionId) {
    return db.prepare(`SELECT count(*) AS total FROM ${table} WHERE election_id = ?`).get(electionId).total;
  }

  function appendAudit(electionId, at, action, details) {
    const previous = db.prepare('SELECT digest FROM audit WHERE election_id = ? ORDER BY sequence DESC LIMIT 1').get(electionId);
    const digest = sha256(JSON.stringify([previous?.digest ?? initialDigest, electionId, at, action, details]));
    db.prepare('INSERT INTO audit (election_id, at, action, details, digest) VALUES (?, ?, ?, ?, ?)')
      .run(electionId, at, action, JSON.stringify(details), digest);
  }

  function auditLog(electionId) {
    return db.prepare('SELECT at, action, details, digest FROM audit WHERE election_id = ? ORDER BY sequence')
      .all(electionId).map(row => ({ ...row, details: JSON.parse(row.details) }));
  }

  function verifyAudit(electionId, events) {
    let previous = initialDigest;
    for (const { at, action, details, digest } of events) {
      const expected = sha256(JSON.stringify([previous, electionId, at, action, details]));
      if (expected !== digest) return false;
      previous = digest;
    }
    return true;
  }

  function closeAt(election, at, reason) {
    db.prepare("UPDATE elections SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open'")
      .run(at, election.id);
    appendAudit(election.id, at, 'closed', { reason });
    return { ...election, status: 'closed', closed_at: at };
  }

  // Deadline transitions commit before invoking a command which may be rejected.
  // Check again inside mutation transactions where the boundary can be crossed.
  function syncDeadline() {
    const election = latestElection();
    if (election?.status !== 'open' || now() < election.closes_at) return election;
    return transaction(() => {
      const current = getElection();
      if (current.status === 'open' && now() >= current.closes_at) {
        return closeAt(current, current.closes_at, 'deadline');
      }
      return current;
    });
  }

  function requireDraft() {
    const election = getElection();
    requireCondition(election.status === 'draft', 'election_state', 'The election setup is closed.');
    requireCondition(election.locked_at === null, 'draft_locked', 'Election setup locks once invitations have started.');
    return election;
  }

  function formatSummary(election) {
    return {
      id: election?.id ?? null,
      title: election?.title ?? null,
      status: election?.status ?? 'unconfigured',
      durationMinutes: election?.duration_minutes ?? 30,
      eligible: election ? count('voters', election.id) : 0,
      ballotsCast: election ? count('ballots', election.id) : 0,
      openedAt: election?.opened_at ?? null,
      closesAt: election?.closes_at ?? null,
      invitationClosesAt: election?.opened_at == null ? null : election.opened_at + invitationWindow,
      closedAt: election?.closed_at ?? null,
      certifiedAt: election?.certified_at ?? null,
    };
  }

  function summary() {
    return formatSummary(syncDeadline());
  }

  function createElection({ title, durationMinutes = 30 } = {}) {
    const name = cleanText(title, 'Election title', 150);
    requireCondition(Number.isInteger(durationMinutes) && durationMinutes >= 10 && durationMinutes <= 1440,
      'invalid_input', 'Choose a whole number of minutes between 10 and 1,440.');
    syncDeadline();
    return transaction(() => {
      const existing = latestElection();
      if (existing?.status === 'draft') {
        requireDraft();
        db.prepare('UPDATE elections SET title = ?, duration_minutes = ? WHERE id = ?')
          .run(name, durationMinutes, existing.id);
        appendAudit(existing.id, now(), 'setup_updated', { durationMinutes });
        return formatSummary(getElection());
      }
      requireCondition(!existing || existing.status === 'certified', 'election_state', 'Finish and certify the current election first.');
      requireCondition(!existing || pendingReportRecipients(existing).length === 0, 'reports_pending',
        'Send the certified reports before creating another election.');
      const id = randomUUID();
      db.prepare("INSERT INTO elections (id, title, duration_minutes, status) VALUES (?, ?, ?, 'draft')")
        .run(id, name, durationMinutes);
      appendAudit(id, now(), 'created', { durationMinutes });
      return formatSummary(getElection());
    });
  }

  function replaceVoters(input) {
    const rows = voterRows(input);
    return transaction(() => {
      const election = requireDraft();
      db.prepare('DELETE FROM voters WHERE election_id = ?').run(election.id);
      const insert = db.prepare(`INSERT INTO voters (id, election_id, first_name, last_name, mobile, email)
        VALUES (?, ?, ?, ?, ?, ?)`);
      for (const row of rows) insert.run(randomUUID(), election.id, row.firstName, row.lastName, row.mobile, row.email);
      appendAudit(election.id, now(), 'voters_saved', { eligible: rows.length });
      return { eligible: rows.length };
    });
  }

  function replaceCandidates(input) {
    const positions = candidateRows(input);
    return transaction(() => {
      const election = requireDraft();
      db.prepare('DELETE FROM positions WHERE election_id = ?').run(election.id);
      const insertPosition = db.prepare('INSERT INTO positions (id, election_id, name, ordinal) VALUES (?, ?, ?, ?)');
      const insertCandidate = db.prepare('INSERT INTO candidates (id, position_id, name, mobile, ordinal) VALUES (?, ?, ?, ?, ?)');
      let candidateCount = 0;
      positions.forEach(({ name, candidates }, index) => {
        const positionId = randomUUID();
        insertPosition.run(positionId, election.id, name, index);
        candidates.forEach((candidate, candidateIndex) => {
          insertCandidate.run(randomUUID(), positionId, candidate.name, candidate.mobile, candidateIndex);
        });
        candidateCount += candidates.length;
      });
      const detail = { positions: positions.length, candidates: candidateCount };
      appendAudit(election.id, now(), 'candidates_saved', detail);
      return detail;
    });
  }

  function setObservers(input) {
    const emails = observerEmails(input);
    requireCondition(!emails.includes(administrator), 'invalid_input', 'Use different addresses for the super admin and observers.');
    return transaction(() => {
      const election = requireDraft();
      db.prepare('DELETE FROM observers WHERE election_id = ?').run(election.id);
      const insert = db.prepare('INSERT INTO observers (id, election_id, email) VALUES (?, ?, ?)');
      for (const email of emails) insert.run(randomUUID(), election.id, email);
      appendAudit(election.id, now(), 'observers_saved', { observers: emails.length });
      return { observers: emails.length };
    });
  }

  function resetDraft() {
    return transaction(() => {
      const election = getElection();
      requireCondition(election.status === 'draft', 'election_state', 'Only a draft can be unlocked.');
      db.prepare('UPDATE voters SET version = version + 1, redeemed = 0, sent = 0 WHERE election_id = ?').run(election.id);
      db.prepare('UPDATE observers SET version = version + 1, sent = 0 WHERE election_id = ?').run(election.id);
      db.prepare("DELETE FROM sessions WHERE election_id = ? AND role = 'observer'").run(election.id);
      db.prepare('UPDATE elections SET locked_at = NULL WHERE id = ?').run(election.id);
      appendAudit(election.id, now(), 'setup_reset', { eligible: count('voters', election.id), observers: count('observers', election.id) });
      return formatSummary(getElection());
    });
  }

  function groups(electionId) {
    const rows = db.prepare(`SELECT p.id AS position_id, p.name AS position_name, c.id, c.name FROM positions AS p
      JOIN candidates AS c ON c.position_id = p.id WHERE p.election_id = ? ORDER BY p.ordinal, c.ordinal`).all(electionId);
    const positions = new Map();
    for (const row of rows) {
      if (!positions.has(row.position_id)) positions.set(row.position_id, { id: row.position_id, name: row.position_name, candidates: [] });
      positions.get(row.position_id).candidates.push({ id: row.id, name: row.name });
    }
    return [...positions.values()];
  }

  function inviteTable(role) {
    requireCondition(role === 'voter' || role === 'observer', 'invalid_input', 'Choose voter or observer invitations.');
    return role === 'voter' ? 'voters' : 'observers';
  }

  function invitationStats(electionId) {
    const totals = db.prepare(`SELECT
      (SELECT count(*) FROM voters WHERE election_id = ? AND sent = 1) AS votersSent,
      (SELECT count(*) FROM observers WHERE election_id = ? AND sent = 1) AS observersSent`).get(electionId, electionId);
    return { ...totals };
  }

  function setupReady(electionId) {
    return count('voters', electionId) > 0 && count('positions', electionId) > 0 && count('observers', electionId) >= 3;
  }

  function inviteReady(electionId) {
    const { votersSent, observersSent } = invitationStats(electionId);
    return setupReady(electionId) && votersSent === count('voters', electionId) && observersSent === count('observers', electionId);
  }

  function credentials(role, row) {
    return {
      id: row.id,
      email: row.email,
      username: role === 'voter' ? voterUsernamePrefix + row.id : row.email,
      password: keyedToken(key, 'invitation', role, row.election_id, row.id, row.version).slice(0, 24),
      version: row.version,
    };
  }

  function listInvitations(role) {
    const table = inviteTable(role);
    syncDeadline();
    return transaction(() => {
      const election = getElection();
      const activeVoterRecovery = role === 'voter' && election.status === 'open'
        && now() < election.opened_at + invitationWindow && now() < election.closes_at;
      requireCondition(election.status === 'draft' || activeVoterRecovery, 'election_state', 'The invitation window has closed.');
      requireCondition(setupReady(election.id), 'not_ready', 'Save the voter list, candidate list and observers before sending invitations.');
      if (election.locked_at === null) {
        const at = now();
        db.prepare('UPDATE elections SET locked_at = ? WHERE id = ?').run(at, election.id);
        appendAudit(election.id, at, 'setup_locked', { eligible: count('voters', election.id) });
      }
      const rows = db.prepare(`SELECT id, email, election_id, version FROM ${table}
        WHERE election_id = ? AND sent = 0 ORDER BY email`).all(election.id);
      return rows.map(row => credentials(role, row));
    });
  }

  function markInvitationSent(role, id, version) {
    const table = inviteTable(role);
    return transaction(() => {
      const election = getElection();
      const updated = db.prepare(`UPDATE ${table} SET sent = 1
        WHERE election_id = ? AND id = ? AND version = ? AND sent = 0`).run(election.id, id, version);
      return updated.changes === 1;
    });
  }

  function reissueVoter(voterId) {
    syncDeadline();
    return transaction(() => {
      const election = getElection();
      const at = now();
      requireCondition(election.status === 'open' && at < election.opened_at + invitationWindow && at < election.closes_at,
        'reissue_unavailable', 'Voter invitations can be reissued during the sign-in window.');
      const voter = db.prepare('SELECT * FROM voters WHERE election_id = ? AND id = ?').get(election.id, voterId);
      requireCondition(voter && !voter.voted, 'reissue_unavailable', 'Only unused ballots can be reissued.');
      db.prepare('UPDATE voters SET version = version + 1, redeemed = 0, sent = 0 WHERE id = ?').run(voter.id);
      db.prepare("DELETE FROM sessions WHERE election_id = ? AND role = 'voter' AND subject_id = ?").run(election.id, voter.id);
      appendAudit(election.id, at, 'voter_access_reissued', { count: 1 });
      return credentials('voter', { ...voter, version: voter.version + 1 });
    });
  }

  function startElection() {
    return transaction(() => {
      const election = getElection();
      requireCondition(election.status === 'draft', 'election_state', 'Only a draft election can open.');
      requireCondition(inviteReady(election.id), 'not_ready', 'Send the voter and observer invitations before opening the election.');
      const openedAt = now();
      const closesAt = openedAt + election.duration_minutes * minute;
      db.prepare("UPDATE elections SET status = 'open', opened_at = ?, closes_at = ? WHERE id = ?")
        .run(openedAt, closesAt, election.id);
      appendAudit(election.id, openedAt, 'opened', { closesAt, invitationClosesAt: openedAt + invitationWindow });
      return formatSummary(getElection());
    });
  }

  function closeElection() {
    syncDeadline();
    return transaction(() => {
      const election = getElection();
      if (election.status === 'closed') return formatSummary(election);
      requireCondition(election.status === 'open', 'election_state', 'Only an open election can close.');
      const at = now();
      const reason = at >= election.closes_at ? 'deadline' : 'admin';
      return formatSummary(closeAt(election, Math.min(at, election.closes_at), reason));
    });
  }

  function session(token) {
    if (typeof token !== 'string' || !sessionPattern.test(token)) return null;
    const row = db.prepare('SELECT * FROM sessions WHERE digest = ?').get(sha256(token));
    if (!row || row.expires_at <= now()) return null;
    if ((row.role === 'voter' || row.role === 'observer') && latestElection()?.id !== row.election_id) return null;
    return row;
  }

  function issueSession(role, at, electionId = null, subjectId = null, expiresAt = at + workSession) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(at);
    db.prepare('INSERT INTO sessions (digest, role, election_id, subject_id, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(token), role, electionId, subjectId, expiresAt);
    return { token, role, expiresAt };
  }

  function invalidCredentials() {
    throw new ElectionError('invalid_credentials', 'The sign-in details are invalid or have already been used.');
  }

  function login({ role, email, username, password } = {}) {
    const normalizedEmail = typeof email === 'string' && email.length <= 254 ? email.trim().toLowerCase() : '';
    if (role === 'admin') {
      const validPassword = verifyPassword(password, adminPasswordHash);
      if (!validPassword || !safeEqual(normalizedEmail, administrator)) invalidCredentials();
      return transaction(() => issueSession(role, now()));
    }
    if (role !== 'observer' && role !== 'voter') invalidCredentials();
    if (role === 'voter' && (typeof username !== 'string' || !voterUsernamePattern.test(username))) invalidCredentials();
    syncDeadline();
    return transaction(() => {
      const election = latestElection();
      if (!election) invalidCredentials();
      const at = now();
      if (role === 'observer') {
        const observer = db.prepare('SELECT * FROM observers WHERE election_id = ? AND email = ? AND sent = 1')
          .get(election.id, normalizedEmail);
        if (!observer || !safeEqual(password, credentials(role, observer).password)) invalidCredentials();
        return issueSession(role, at, election.id, observer.id);
      }
      const voterId = username.toLowerCase().slice(voterUsernamePrefix.length);
      const voter = db.prepare('SELECT * FROM voters WHERE election_id = ? AND id = ? AND sent = 1')
        .get(election.id, voterId);
      if (!voter || voter.redeemed || !safeEqual(password, credentials(role, voter).password)) invalidCredentials();
      requireCondition(election.status === 'open' && at < election.closes_at,
        'voting_closed', 'Sign-in is available while voting is open.');
      requireCondition(at < election.opened_at + invitationWindow,
        'invitation_closed', 'The ten-minute sign-in window has closed.');
      db.prepare('UPDATE voters SET redeemed = 1 WHERE id = ?').run(voter.id);
      return issueSession(role, at, election.id, voter.id, election.closes_at);
    });
  }

  function authenticate(token) {
    const row = session(token);
    return row ? { role: row.role, expiresAt: row.expires_at } : null;
  }

  function logout(token) {
    if (typeof token === 'string' && sessionPattern.test(token)) {
      db.prepare('DELETE FROM sessions WHERE digest = ?').run(sha256(token));
    }
  }

  function ballot() {
    const election = syncDeadline();
    requireCondition(election?.status === 'open' && now() < election.closes_at, 'voting_closed', 'Voting is closed.');
    return { election: formatSummary(election), positions: groups(election.id) };
  }

  function selectedCandidates(positions, selections) {
    requireCondition(selections && typeof selections === 'object' && !Array.isArray(selections)
      && Object.keys(selections).length === positions.length,
    'invalid_ballot', 'Choose one candidate in every position.');
    return positions.map(position => {
      requireCondition(Object.hasOwn(selections, position.id), 'invalid_ballot', 'Choose one candidate in every position.');
      const choice = selections[position.id];
      requireCondition(position.candidates.some(candidate => candidate.id === choice),
        'invalid_ballot', 'A selection does not match the candidate list.');
      return choice;
    });
  }

  function castVote(token, selections) {
    syncDeadline();
    return transaction(() => {
      const current = session(token);
      requireCondition(current && (current.role === 'voter' || current.role === 'receipt'),
        'unauthorized', 'Sign in using a voter invitation.');
      const receipt = keyedToken(key, 'receipt', token);
      if (current.role === 'receipt') return { receipt };

      const election = getElection();
      const at = now();
      requireCondition(election.status === 'open' && current.election_id === election.id && at < election.closes_at,
        'voting_closed', 'Voting is closed.');
      const choices = selectedCandidates(groups(election.id), selections);
      const voter = db.prepare('UPDATE voters SET voted = 1 WHERE id = ? AND election_id = ? AND redeemed = 1 AND voted = 0')
        .run(current.subject_id, election.id);
      requireCondition(voter.changes === 1, 'unauthorized', 'This invitation has already been used.');

      // Store the vote without an account, session, receipt, or per-ballot time.
      db.prepare('INSERT INTO ballots (id, election_id, selections) VALUES (?, ?, ?)')
        .run(randomUUID(), election.id, JSON.stringify(choices));
      db.prepare('INSERT INTO receipts (digest, election_id) VALUES (?, ?)').run(sha256(receipt), election.id);
      db.prepare("UPDATE sessions SET role = 'receipt', subject_id = NULL, expires_at = ? WHERE digest = ?")
        .run(at + receiptSession, current.digest);
      return { receipt };
    });
  }

  function verifyReceipt(receipt) {
    if (typeof receipt !== 'string' || !receiptPattern.test(receipt)) return { accepted: false };
    return { accepted: Boolean(db.prepare('SELECT digest FROM receipts WHERE digest = ?').get(sha256(receipt))) };
  }

  function adminDashboard() {
    const election = syncDeadline();
    if (!election) {
      return {
        election: formatSummary(), voters: [], candidates: [], observers: [], invitations: { votersSent: 0, observersSent: 0 },
        ready: false, setupReady: false, setupLocked: false, reportsPending: 0, audit: [],
      };
    }
    const voters = db.prepare(`SELECT id, first_name AS firstName, last_name AS lastName, mobile, email, sent AS invited,
      redeemed, voted FROM voters WHERE election_id = ? ORDER BY first_name, last_name, email`).all(election.id)
      .map(row => ({ ...row, invited: Boolean(row.invited), redeemed: Boolean(row.redeemed), voted: Boolean(row.voted) }));
    const candidates = db.prepare(`SELECT c.id, c.name, p.name AS position, c.mobile FROM positions AS p
      JOIN candidates AS c ON c.position_id = p.id WHERE p.election_id = ? ORDER BY p.ordinal, c.ordinal`)
      .all(election.id).map(row => ({ ...row }));
    const observers = db.prepare('SELECT id, email, sent AS invited FROM observers WHERE election_id = ? ORDER BY email')
      .all(election.id).map(row => ({ ...row, invited: Boolean(row.invited) }));
    return {
      election: formatSummary(election), voters, candidates, observers,
      invitations: invitationStats(election.id),
      ready: inviteReady(election.id),
      setupReady: setupReady(election.id),
      setupLocked: election.locked_at !== null,
      reportsPending: election.status === 'certified' ? pendingReportRecipients(election).length : 0,
      audit: auditLog(election.id),
    };
  }

  function observerDashboard() {
    const election = syncDeadline();
    requireCondition(election, 'election_missing', 'Create an election first.');
    return {
      election: formatSummary(election),
      invitations: invitationStats(election.id),
      audit: auditLog(election.id),
    };
  }

  function countResults(election) {
    const positions = groups(election.id);
    const totals = positions.map(position => new Map(position.candidates.map(candidate => [candidate.id, 0])));
    let ballotsCast = 0;
    for (const ballotRecord of db.prepare('SELECT selections FROM ballots WHERE election_id = ?').iterate(election.id)) {
      const choices = JSON.parse(ballotRecord.selections);
      requireCondition(Array.isArray(choices) && choices.length === positions.length,
        'invalid_results', 'Ballots could not be reconciled with the ballot definition.');
      for (let index = 0; index < positions.length; index += 1) {
        const counts = totals[index];
        const choice = choices[index];
        requireCondition(counts.has(choice), 'invalid_results', 'A ballot contains an unrecognized candidate.');
        counts.set(choice, counts.get(choice) + 1);
      }
      ballotsCast += 1;
    }
    const checkedIn = db.prepare('SELECT count(*) AS total FROM voters WHERE election_id = ? AND voted = 1').get(election.id).total;
    requireCondition(ballotsCast === checkedIn && ballotsCast === count('receipts', election.id),
      'invalid_results', 'Ballots, voting participation and issued receipts do not reconcile.');
    const electionSummary = formatSummary(election);
    const resultsByPosition = positions.map((position, index) => ({
      ...position,
      candidates: position.candidates.map(candidate => ({ ...candidate, votes: totals[index].get(candidate.id) })),
    }));
    const digest = sha256(JSON.stringify({
      id: electionSummary.id, title: electionSummary.title, eligible: electionSummary.eligible, ballotsCast,
      openedAt: electionSummary.openedAt, closedAt: electionSummary.closedAt, positions: resultsByPosition,
    }));
    requireCondition(!election.results_digest || election.results_digest === digest,
      'invalid_results', 'The tally does not match the certified result.');
    return { ...electionSummary, positions: resultsByPosition, digest };
  }

  function results(role = 'public') {
    const election = syncDeadline();
    const committee = role === 'admin' || role === 'observer';
    requireCondition(election?.status === 'certified' || (committee && election?.status === 'closed'),
      'results_unavailable', 'Election results are unavailable at this stage.');
    return countResults(election);
  }

  function certifyElection() {
    syncDeadline();
    return transaction(() => {
      const election = getElection();
      if (election.status === 'certified') return countResults(election);
      requireCondition(election.status === 'closed', 'election_state', 'Close the election before certifying the result.');
      const tally = countResults(election);
      requireCondition(verifyAudit(election.id, auditLog(election.id)), 'invalid_results', 'The audit log did not pass its integrity check.');
      const at = now();
      db.prepare("UPDATE elections SET status = 'certified', certified_at = ?, results_digest = ? WHERE id = ?")
        .run(at, tally.digest, election.id);
      appendAudit(election.id, at, 'certified', { ballotsCast: tally.ballotsCast, digest: tally.digest });
      return { ...tally, status: 'certified', certifiedAt: at };
    });
  }

  function reportRecipients(election) {
    const recipients = db.prepare("SELECT email, 'observer' AS role FROM observers WHERE election_id = ? ORDER BY email")
      .all(election.id);
    return [{ email: administrator, role: 'admin' }, ...recipients];
  }

  function pendingReportRecipients(election) {
    const delivered = new Set(db.prepare('SELECT email FROM report_delivery WHERE election_id = ?').all(election.id).map(row => row.email));
    return reportRecipients(election).filter(recipient => !delivered.has(recipient.email))
      .map(recipient => ({ ...recipient, electionId: election.id }));
  }

  function listReportRecipients() {
    const election = getElection();
    requireCondition(election.status === 'certified', 'results_unavailable', 'Certify the election before sending results.');
    return pendingReportRecipients(election);
  }

  function markReportSent(electionId, email) {
    return transaction(() => {
      const election = db.prepare("SELECT * FROM elections WHERE id = ? AND status = 'certified'").get(electionId);
      requireCondition(election && reportRecipients(election).some(recipient => recipient.email === email),
        'not_found', 'The result recipient is unavailable.');
      return db.prepare('INSERT OR IGNORE INTO report_delivery (election_id, email) VALUES (?, ?)')
        .run(electionId, email).changes === 1;
    });
  }

  return {
    summary, createElection, replaceVoters, replaceCandidates, setObservers, resetDraft, listInvitations, markInvitationSent,
    reissueVoter, startElection, closeElection, login, authenticate, logout, ballot, castVote, verifyReceipt, adminDashboard,
    observerDashboard, results, certifyElection, listReportRecipients, markReportSent,
  };
}
