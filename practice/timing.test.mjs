import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElectionClock } from './timing.mjs';

const minute = 60_000;
const start = Date.UTC(2026, 11, 11, 18);

function fixture() {
  let time = start;
  return { clock: createElectionClock(() => time), setTime: value => { time = value; } };
}

test('default election automatically closes exactly 30 minutes after opening', () => {
  const { clock, setTime } = fixture();
  assert.equal(clock.read().status, 'upcoming');
  assert.equal(clock.start(), true);
  const cutoff = start + 30 * minute;
  assert.equal(clock.read().deadlineAt, cutoff);
  setTime(cutoff - 1);
  assert.equal(clock.read().status, 'open');
  setTime(cutoff);
  assert.equal(clock.read().status, 'closed');
  assert.equal(clock.read().endedAt, cutoff);
  assert.equal(clock.read().closeReason, 'deadline');
  assert.equal(clock.start(), false);
});

test('the invitation can be redeemed once just before expiration and fails at expiration', () => {
  const before = fixture();
  before.clock.start();
  before.setTime(start + 10 * minute - 1);
  assert.equal(before.clock.redeemInvitation(), 'accepted');
  assert.equal(before.clock.redeemInvitation(), 'used');

  const atDeadline = fixture();
  atDeadline.clock.start();
  atDeadline.setTime(start + 10 * minute);
  assert.equal(atDeadline.clock.read().status, 'open');
  assert.equal(atDeadline.clock.redeemInvitation(), 'expired');
  assert.equal(atDeadline.clock.acceptBallot(), false);
});

test('signing in before the invitation expires allows one ballot before poll close', () => {
  const { clock, setTime } = fixture();
  clock.start();
  assert.equal(clock.redeemInvitation(), 'accepted');
  setTime(start + 10 * minute);
  assert.equal(clock.acceptBallot(), true);
  assert.equal(clock.acceptBallot(), false);

  const late = fixture();
  late.clock.start(12);
  assert.equal(late.clock.redeemInvitation(), 'accepted');
  late.setTime(start + 12 * minute);
  assert.equal(late.clock.acceptBallot(), false);
});

test('manual early closure prevents new votes and keeps its recorded time', () => {
  const { clock, setTime } = fixture();
  assert.equal(clock.start(0), false);
  assert.equal(clock.start(2.5), false);
  assert.equal(clock.start(12), true);
  assert.equal(clock.redeemInvitation(), 'accepted');
  setTime(start + 2 * minute);
  assert.equal(clock.end(), true);
  assert.equal(clock.acceptBallot(), false);
  assert.equal(clock.redeemInvitation(), 'closed');
  setTime(start + 15 * minute);
  assert.equal(clock.read().endedAt, start + 2 * minute);
  assert.equal(clock.read().closeReason, 'manual');
  assert.equal(clock.certify(), true);
  assert.equal(clock.read().status, 'certified');
});

test('one-use sign-in and vote limits apply independently to each invitation', () => {
  const { clock } = fixture();
  assert.equal(clock.start(), true);
  assert.equal(clock.redeemInvitation('voter-1'), 'accepted');
  assert.equal(clock.redeemInvitation('voter-1'), 'used');
  assert.equal(clock.acceptBallot('voter-1'), true);
  assert.equal(clock.acceptBallot('voter-1'), false);
  assert.equal(clock.acceptBallot('voter-2'), false);
  assert.equal(clock.redeemInvitation('voter-2'), 'accepted');
  assert.equal(clock.acceptBallot('voter-2'), true);
});
