export const DEFAULT_VOTING_MINUTES = 30;
export const INVITATION_MINUTES = 10;

const minute = 60_000;

export function createElectionClock(now = Date.now) {
  let startedAt = null;
  let deadlineAt = null;
  let endedAt = null;
  let closeReason = null;
  let certified = false;
  const redeemedInvitations = new Set();
  const acceptedBallots = new Set();

  function read() {
    const observedAt = now();
    if (deadlineAt !== null && endedAt === null && observedAt >= deadlineAt) {
      endedAt = deadlineAt;
      closeReason = 'deadline';
    }
    let status = 'upcoming';
    if (certified) status = 'certified';
    else if (endedAt !== null) status = 'closed';
    else if (startedAt !== null) status = 'open';
    const inviteExpiresAt = startedAt === null ? null : startedAt + INVITATION_MINUTES * minute;
    return { status, observedAt, startedAt, deadlineAt, endedAt, closeReason, inviteExpiresAt };
  }

  function start(minutes = DEFAULT_VOTING_MINUTES) {
    const current = read();
    if (current.status !== 'upcoming' || !Number.isSafeInteger(minutes) || minutes < 1) return false;
    const proposedDeadline = current.observedAt + minutes * minute;
    if (!Number.isFinite(new Date(proposedDeadline).getTime())) return false;
    startedAt = current.observedAt;
    deadlineAt = proposedDeadline;
    return true;
  }

  function end() {
    const current = read();
    if (current.status !== 'open') return false;
    endedAt = current.observedAt;
    closeReason = 'manual';
    return true;
  }

  function certify() {
    if (read().status !== 'closed') return false;
    certified = true;
    return true;
  }

  function redeemInvitation(id = 'demo') {
    const current = read();
    if (current.status !== 'open') return 'closed';
    if (current.observedAt >= current.inviteExpiresAt) return 'expired';
    if (redeemedInvitations.has(id)) return 'used';
    redeemedInvitations.add(id);
    return 'accepted';
  }

  function acceptBallot(id = 'demo') {
    if (read().status !== 'open' || !redeemedInvitations.has(id) || acceptedBallots.has(id)) return false;
    acceptedBallots.add(id);
    return true;
  }

  return {
    read, start, end, certify, redeemInvitation, acceptBallot,
    isInvitationUsed: id => redeemedInvitations.has(id),
  };
}
