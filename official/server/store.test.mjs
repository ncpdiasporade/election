import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { hashPassword } from './store.mjs';
import { openElectionStore } from './store-node.mjs';

const minute = 60_000;
const epoch = Date.UTC(2026, 11, 12, 9);
const fixture = {
  adminEmail: 'admin@example.test',
  adminPasswordHash: hashPassword('sandbox-admin-password'),
  inviteKey: 'fixture-key-unused-by-actual-voters',
};

function voters() {
  return ['alpha', 'beta', 'gamma'].map(name => ({
    firstName: 'Sample', lastName: name, email: `${name}@example.test`, mobile: '+491234000000',
  }));
}

function candidates() {
  return [
    { name: 'Sample A', position: 'Chair', mobile: '+491234000001' },
    { name: 'Sample B', position: 'Chair', mobile: '+491234000002' },
    { name: 'Sample C', position: 'Secretary', mobile: '+491234000003' },
  ];
}

function prepare(store) {
  store.createElection({ title: 'Sample election' });
  store.replaceVoters(voters());
  store.replaceCandidates(candidates());
  store.setObservers(['first@example.test', 'second@example.test', 'third@example.test']);
}

function dispatch(store, role) {
  const invitations = store.listInvitations(role);
  for (const { id, version } of invitations) assert.equal(store.markInvitationSent(role, id, version), true);
  return invitations;
}

function open(store) {
  prepare(store);
  const invitations = dispatch(store, 'voter');
  dispatch(store, 'observer');
  store.startElection();
  return invitations;
}

function selectFirst(store) {
  return Object.fromEntries(store.ballot().positions.map(({ id, candidates }) => [id, candidates[0].id]));
}

function loginVoter(store, invite) {
  return store.login({ role: 'voter', ...invite }).token;
}

function memory(t, now = () => epoch) {
  const store = openElectionStore({ databasePath: ':memory:', ...fixture, now });
  t.after(() => store.close());
  return store;
}

function persistent(t) {
  const folder = mkdtempSync(join(tmpdir(), 'election-store-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return { ...fixture, databasePath: join(folder, 'private.sqlite') };
}

test('validates distinct voters, rolls back rejected uploads, and freezes setup before dispatch', t => {
  const store = memory(t);
  prepare(store);
  const rows = voters();
  rows[2].email = rows[0].email.toUpperCase();
  assert.throws(() => store.replaceVoters(rows), { code: 'invalid_input' });
  assert.equal(store.adminDashboard().voters.length, 3);
  assert.throws(() => store.startElection(), { code: 'not_ready' });
  const invitations = store.listInvitations('voter');
  assert.equal(store.adminDashboard().setupLocked, true);
  assert.throws(() => store.replaceCandidates(candidates()), { code: 'draft_locked' });
  const next = store.listInvitations('voter');
  assert.deepEqual(next, invitations);
  assert.equal(store.markInvitationSent('voter', next[0].id, next[0].version + 1), false);
  assert.equal(store.markInvitationSent('voter', next[0].id, next[0].version), true);
  assert.equal(store.listInvitations('voter').length, 2);
});

test('single-use sign-in expires at ten minutes and voting expires at the poll cutoff', t => {
  let now = epoch;
  const store = memory(t, () => now);
  const [first, second, third] = open(store);
  now = epoch + 10 * minute - 1;
  const firstToken = loginVoter(store, first);
  const secondToken = loginVoter(store, second);
  assert.throws(() => loginVoter(store, first), { code: 'invalid_credentials' });
  now += 1;
  assert.throws(() => loginVoter(store, third), { code: 'invitation_closed' });
  now = epoch + 30 * minute - 1;
  const selections = selectFirst(store);
  assert.throws(() => store.castVote(firstToken, {}), { code: 'invalid_ballot' });
  assert.ok(store.castVote(firstToken, selections).receipt);
  now += 1;
  assert.throws(() => store.castVote(secondToken, selections), { code: 'unauthorized' });
  assert.equal(store.summary().closedAt, now);
  assert.deepEqual(store.adminDashboard().audit.at(-1).details, { reason: 'deadline' });
});

test('results exclude personal details and publish after the private count and certification', t => {
  const store = memory(t);
  const [first] = open(store);
  const token = loginVoter(store, first);
  const receipt = store.castVote(token, selectFirst(store)).receipt;
  assert.deepEqual(store.verifyReceipt(receipt), { accepted: true });
  assert.deepEqual(store.verifyReceipt('Unknown'), { accepted: false });
  assert.equal(store.authenticate(token).role, 'receipt');
  assert.deepEqual(store.castVote(token), { receipt });
  assert.equal(store.summary().ballotsCast, 1);
  assert.throws(() => store.results('observer'), { code: 'results_unavailable' });
  assert.throws(() => store.results(), { code: 'results_unavailable' });

  store.closeElection();
  assert.throws(() => store.results(), { code: 'results_unavailable' });
  const draftResult = store.results('observer');
  assert.deepEqual(draftResult.positions.map(position => position.candidates.map(candidate => candidate.votes)), [[1, 0], [1]]);
  const result = store.certifyElection();
  assert.equal(result.digest, draftResult.digest);
  assert.deepEqual(store.results(), result);
  assert.doesNotMatch(JSON.stringify({ result, observer: store.observerDashboard() }), /@example|\+49|alpha|receipt/);
  const recipients = store.listReportRecipients();
  assert.equal(recipients.length, 4);
  assert.equal(store.markReportSent(recipients[0].electionId, recipients[0].email), true);
  assert.equal(store.markReportSent(recipients[0].electionId, recipients[0].email), false);
  assert.equal(store.listReportRecipients().length, 3);
});

test('voter recovery rotates an uncast invitation and revokes the first session', t => {
  let now = epoch;
  const store = memory(t, () => now);
  const [first, second] = open(store);
  const staleToken = loginVoter(store, first);
  const freshInvite = store.reissueVoter(first.id);
  assert.equal(store.authenticate(staleToken), null);
  assert.notEqual(freshInvite.password, first.password);
  assert.throws(() => loginVoter(store, freshInvite), { code: 'invalid_credentials' });
  assert.equal(store.markInvitationSent('voter', freshInvite.id, freshInvite.version), true);
  assert.throws(() => loginVoter(store, first), { code: 'invalid_credentials' });
  const token = loginVoter(store, freshInvite);
  store.castVote(token, selectFirst(store));
  assert.throws(() => store.reissueVoter(first.id), { code: 'reissue_unavailable' });
  now += 10 * minute;
  assert.throws(() => store.reissueVoter(second.id), { code: 'reissue_unavailable' });
});

test('a lost cast response survives process reopen, with no identity or receipt in the ballot record', t => {
  const config = persistent(t);
  let store = openElectionStore({ ...config, now: () => epoch });
  const [first] = open(store);
  const token = loginVoter(store, first);
  const { receipt } = store.castVote(token, selectFirst(store));
  store.close();

  store = openElectionStore({ ...config, now: () => epoch });
  assert.deepEqual(store.castVote(token), { receipt });
  assert.equal(store.summary().ballotsCast, 1);
  store.close();

  const db = new DatabaseSync(config.databasePath, { readOnly: true });
  try {
    const [ballot] = db.prepare('SELECT * FROM ballots').all();
    assert.deepEqual(Object.keys(ballot), ['id', 'election_id', 'selections']);
    assert.doesNotMatch(JSON.stringify(ballot), new RegExp(first.id));
    const [session] = db.prepare('SELECT * FROM sessions').all();
    assert.equal(session.role, 'receipt');
    assert.equal(session.subject_id, null);
  } finally {
    db.close();
  }
});

function raceWorker(config, token, selections) {
  const moduleUrl = new URL('./store-node.mjs', import.meta.url).href;
  const script = `
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.moduleUrl).then(({ openElectionStore }) => {
      const store = openElectionStore({ ...workerData.config, now: () => workerData.epoch });
      parentPort.once('message', () => {
        try {
          parentPort.postMessage(store.castVote(workerData.token, workerData.selections));
        } finally {
          store.close();
        }
      });
      parentPort.postMessage('ready');
    });`;
  return new Worker(script, { eval: true, workerData: { moduleUrl, config, epoch, token, selections } });
}

function nextMessage(worker) {
  return new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

test('simultaneous vote submissions share a single committed ballot and the same receipt', async t => {
  const config = persistent(t);
  const store = openElectionStore({ ...config, now: () => epoch });
  t.after(() => store.close());
  const [first] = open(store);
  const token = loginVoter(store, first);
  const selections = selectFirst(store);
  const workers = [raceWorker(config, token, selections), raceWorker(config, token, selections)];
  t.after(() => Promise.all(workers.map(worker => worker.terminate())));
  assert.deepEqual(await Promise.all(workers.map(nextMessage)), ['ready', 'ready']);
  const replies = Promise.all(workers.map(nextMessage));
  workers.forEach(worker => worker.postMessage('cast'));
  const [left, right] = await replies;
  assert.equal(left.receipt, right.receipt);
  assert.equal(store.summary().ballotsCast, 1);
  assert.deepEqual(store.verifyReceipt(right.receipt), { accepted: true });
});

test('resetting a draft invalidates previous invitations and read-only sessions', t => {
  const store = memory(t);
  prepare(store);
  const [voter] = dispatch(store, 'voter');
  const [observer] = dispatch(store, 'observer');
  const { token } = store.login({ role: 'observer', ...observer });
  store.resetDraft();
  assert.equal(store.authenticate(token), null);
  assert.equal(store.adminDashboard().setupLocked, false);
  assert.equal(store.adminDashboard().invitations.observersSent, 0);
  assert.throws(() => store.login({ role: 'observer', ...observer }), { code: 'invalid_credentials' });
  assert.equal(store.markInvitationSent('voter', voter.id, voter.version), false);
  const [newObserver] = dispatch(store, 'observer');
  assert.notEqual(newObserver.password, observer.password);
  dispatch(store, 'voter');
  store.startElection();
  assert.throws(() => store.resetDraft(), { code: 'election_state' });
});

test('a new election waits for all previously certified results to be dispatched', t => {
  const store = memory(t);
  open(store);
  store.closeElection();
  store.certifyElection();
  assert.throws(() => store.createElection({ title: 'Second election' }), { code: 'reports_pending' });
  for (const { electionId, email } of store.listReportRecipients()) store.markReportSent(electionId, email);
  assert.equal(store.createElection({ title: 'Second election' }).title, 'Second election');
});
