import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conditionalApprove, giveConsent, runBackgroundCheck, respond, assess, canDecideOnRecord, approve, deny, signLease, stepIndex, STEPS } from '../js/applicationFlow.js';

const listing = { id: 'l1', title: 'Test home', address: '1 Main St', city: 'Palo Alto', rent: 3000 };
const T0 = new Date('2026-12-13T10:00:00Z');
const days = (n) => new Date(T0.getTime() + n * 864e5);
const mk = (o = {}) => ({ id: 'a', listingId: 'l1', mine: true, status: 'submitted', consent: false, shared: { name: 'Sam' }, demoRecords: [], history: [], ...o });

test('background check is refused before a conditional yes', () => {
  assert.throws(() => runBackgroundCheck(mk({ consent: true }), T0), /conditional/i);
});

test('background check is refused without the renter’s consent', () => {
  const a = mk();
  conditionalApprove(a, T0);
  assert.equal(a.status, 'conditional');
  assert.throws(() => runBackgroundCheck(a, T0), /consent/i);
});

test('demo renters (not mine) consent on their own; my applications wait for me', () => {
  const theirs = mk({ mine: false });
  conditionalApprove(theirs, T0);
  assert.equal(theirs.consent, true);
  const mine = mk();
  conditionalApprove(mine, T0);
  assert.equal(mine.consent, false);
  giveConsent(mine, T0);
  assert.equal(mine.consent, true);
});

test('a clean check clears; only considerable records go to review with a 7-day window', () => {
  const clean = mk({ demoRecords: [{ offense: 'x', year: 2010, outcome: 'arrest' }] });
  conditionalApprove(clean, T0); giveConsent(clean, T0); runBackgroundCheck(clean, T0);
  assert.equal(clean.status, 'cleared');
  assert.deepEqual(clean.records, []);
  const rec = mk({ demoRecords: [{ offense: 'DUI', year: 2016, outcome: 'conviction' }] });
  conditionalApprove(rec, T0); giveConsent(rec, T0); runBackgroundCheck(rec, T0);
  assert.equal(rec.status, 'review');
  assert.equal(rec.reviewDue, days(7).toISOString());
});

test('cannot deny on a record before assessment and before the renter responds or the window ends', () => {
  const a = mk({ demoRecords: [{ offense: 'DUI', year: 2016, outcome: 'conviction' }] });
  conditionalApprove(a, T0); giveConsent(a, T0); runBackgroundCheck(a, T0);
  assert.equal(canDecideOnRecord(a, days(1)), false);
  assert.throws(() => deny(a, listing, ['Record'], days(1)), /assessment|wait/i);
  assess(a, { nature: 'Single DUI', timeSince: '10 years', rehabilitation: 'Completed program', relevance: 'Not related to tenancy' }, days(1));
  assert.equal(canDecideOnRecord(a, days(1)), false);
  respond(a, 'I completed a program in 2017.', days(2));
  assert.equal(canDecideOnRecord(a, days(2)), true);
  const b = mk({ demoRecords: [{ offense: 'DUI', year: 2016, outcome: 'conviction' }] });
  conditionalApprove(b, T0); giveConsent(b, T0); runBackgroundCheck(b, T0);
  assess(b, { nature: 'n', timeSince: 't', rehabilitation: 'r', relevance: 'x' }, days(1));
  assert.equal(canDecideOnRecord(b, days(7)), true);
});

test('deny writes an adverse action notice', () => {
  const a = mk();
  deny(a, listing, ['Monthly income is below 3× the renter’s share of rent.'], T0);
  assert.equal(a.status, 'denied');
  assert.match(a.notice, /did not make this decision/);
  assert.match(a.notice, /1 Main St/);
});

test('deny needs at least one reason', () => {
  assert.throws(() => deny(mk(), listing, [], T0), /reason/i);
});

test('approve then sign lease; commission charged to landlord', () => {
  const a = mk();
  conditionalApprove(a, T0); giveConsent(a, T0); runBackgroundCheck(a, T0);
  approve(a, T0);
  assert.equal(a.status, 'approved');
  signLease(a, listing, 0.08, T0);
  assert.equal(a.status, 'leased');
  assert.deepEqual(a.commission, { amount: 240, rate: 0.08, paidBy: 'landlord' });
  assert.equal(stepIndex(a), STEPS.length);
  assert.ok(a.history.length >= 5);
});

test('approve is refused straight from submitted (check comes first)', () => {
  assert.throws(() => approve(mk(), T0), /background/i);
});
