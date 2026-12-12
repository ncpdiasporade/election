import { createHash } from 'node:crypto';

const BATCH_SIZE = 24;
const CONCURRENCY = 4;

function messageId(origin, ...fields) {
  const hash = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  return `<${hash}@${new URL(origin).hostname}>`;
}

function invitationMessage(origin, election, role, invitation) {
  const voter = role === 'voter';
  const page = `${origin}/official/#${voter ? 'vote' : 'observer'}`;
  const english = voter
    ? 'Sign in once within 10 minutes after voting opens. Use these details only for yourself.'
    : 'Open the observer sign-in to follow voting and review the count after it closes.';
  const bangla = voter
    ? 'ভোট শুরু হওয়ার পর ১০ মিনিটের মধ্যে একবার লগইন করুন। এই তথ্য অন্য কাউকে দেবেন না।'
    : 'ভোটের অগ্রগতি দেখতে ও ভোট শেষে হিসাব মিলিয়ে নিতে পর্যবেক্ষক হিসেবে লগইন করুন।';
  const englishAccount = voter ? 'Username' : 'Email';
  const banglaAccount = voter ? 'ইউজারনেম' : 'ইমেইল';
  const account = voter ? invitation.username : invitation.email;
  return {
    to: invitation.email,
    messageId: messageId(origin, election.id, role, invitation.id, invitation.version),
    subject: voter ? 'Voting invitation | ভোটের আমন্ত্রণ' : 'Election observer access | ভোট দেখার আমন্ত্রণ',
    text: `${election.title}\n${english}\n${page}\n${englishAccount}: ${account}\nPassword: ${invitation.password}\n\n${bangla}\n${page}\n${banglaAccount}: ${account}\nপাসওয়ার্ড: ${invitation.password}`,
  };
}

function csvCell(value) {
  const string = String(value);
  const safe = /^[\t\r\n]/.test(string) || /^[\s]*[=+@-]/.test(string) ? `'${string}` : string;
  return `"${safe.replaceAll('"', '""')}"`;
}

function resultCsv(result) {
  const rows = result.positions.flatMap(position => position.candidates.map(candidate => [
    position.name, candidate.name, candidate.votes,
  ]));
  return '\uFEFF' + [['Position', 'Candidate', 'Votes'], ...rows]
    .map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function resultMessage(origin, result, recipient) {
  return {
    to: recipient.email,
    messageId: messageId(origin, result.id, 'certified-result', recipient.email),
    subject: 'Election results | নির্বাচনের ফল',
    text: `${result.title}\nAccepted ballots: ${result.ballotsCast} of ${result.eligible}\n${origin}/official/#results\n\nমোট ভোট পড়েছে ${result.ballotsCast}টি। ভোটার ছিলেন ${result.eligible} জন। বিস্তারিত হিসাব সংযুক্ত ফাইলে আছে।\nResult fingerprint: ${result.digest}`,
    attachments: [{ filename: 'election-results.csv', content: resultCsv(result), contentType: 'text/csv; charset=utf-8' }],
  };
}

async function deliverBatch(items, send, record) {
  let sent = 0;
  let failed = 0;
  for (let offset = 0; offset < items.length; offset += CONCURRENCY) {
    await Promise.all(items.slice(offset, offset + CONCURRENCY).map(async item => {
      try {
        await send(item);
        record(item);
        sent++;
      } catch {
        failed++;
      }
    }));
  }
  return { sent, failed };
}

export function createElectionDeliveries({ store, mailer, origin }) {
  function remainingInvitations(role) {
    const { voters, observers, invitations } = store.adminDashboard();
    return role === 'voter' ? voters.length - invitations.votersSent : observers.length - invitations.observersSent;
  }

  return {
    async invitations(role) {
      const election = store.summary();
      const invitations = store.listInvitations(role).slice(0, BATCH_SIZE);
      const response = await deliverBatch(invitations,
        item => mailer.send(invitationMessage(origin, election, role, item)),
        item => store.markInvitationSent(role, item.id, item.version));
      return { ...response, remaining: remainingInvitations(role) };
    },
    async reissue(voterId) {
      const election = store.summary();
      const invitation = store.reissueVoter(voterId);
      const response = await deliverBatch([invitation],
        item => mailer.send(invitationMessage(origin, election, 'voter', item)),
        item => store.markInvitationSent('voter', item.id, item.version));
      return { ...response, remaining: remainingInvitations('voter') };
    },
    async reports() {
      const recipients = store.listReportRecipients();
      const result = store.results('admin');
      const response = await deliverBatch(recipients,
        item => mailer.send(resultMessage(origin, result, item)),
        item => store.markReportSent(item.electionId, item.email));
      return { ...response, remaining: store.listReportRecipients().length };
    },
  };
}
