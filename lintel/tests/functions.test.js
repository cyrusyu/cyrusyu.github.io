import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyWebhook } from '../supabase/functions/_shared/stripe.js';
import { invoiceFromLease, filterConsiderable } from '../supabase/functions/_shared/core.js';
import { demoProvider, providerFor } from '../supabase/functions/_shared/screening.js';

const secret = 'whsec_test_secret';
const body = JSON.stringify({ id: 'evt_1', type: 'identity.verification_session.verified', data: { object: { id: 'vs_1' } } });
const sign = (t, payload = body, key = secret) =>
  `t=${t},v1=${createHmac('sha256', key).update(`${t}.${payload}`).digest('hex')}`;

test('a correctly signed Stripe webhook is accepted and parsed', async () => {
  const now = 1_800_000_000;
  const event = await verifyWebhook(body, sign(now - 10), secret, now);
  assert.equal(event.type, 'identity.verification_session.verified');
});

test('a webhook signed with another secret, or a changed body, is refused', async () => {
  const now = 1_800_000_000;
  await assert.rejects(verifyWebhook(body, sign(now, body, 'whsec_other'), secret, now), /signature/i);
  await assert.rejects(verifyWebhook(body.replace('vs_1', 'vs_2'), sign(now), secret, now), /signature/i);
  await assert.rejects(verifyWebhook(body, '', secret, now), /signature/i);
});

test('a webhook older than five minutes is refused (replay protection)', async () => {
  const now = 1_800_000_000;
  await assert.rejects(verifyWebhook(body, sign(now - 301), secret, now), /too old/i);
  // any of several v1 signatures may match (Stripe rolls secrets this way)
  const header = `t=${now},v1=deadbeef,${sign(now).split(',')[1]}`;
  assert.equal((await verifyWebhook(body, header, secret, now)).id, 'evt_1');
});

test('the commission invoice is the rate times the first month in whole cents', () => {
  assert.deepEqual(invoiceFromLease({ rent: 3450, rate: 0.08, address: '1 Main St' }), {
    amountCents: 27600,
    description: 'Lintel placement commission: 8% of the first month’s rent ($3,450) for 1 Main St',
  });
  assert.equal(invoiceFromLease({ rent: 2999, rate: 0.075 }).amountCents, 22493);
});

test('the demo screening provider returns no records, and live needs a contract', async () => {
  assert.deepEqual(await demoProvider.run({ applicantId: 'a' }), { records: [], provider: 'demo' });
  assert.equal(providerFor({ demo: true }), demoProvider);
  assert.throws(() => providerFor({ demo: false }), /screening company/i);
});

test('only adult, unsealed convictions are passed on to the landlord', () => {
  const kept = filterConsiderable([
    { offense: 'A', year: 2016, outcome: 'conviction' },
    { offense: 'B', year: 2018, outcome: 'arrest' },
    { offense: 'C', year: 2012, outcome: 'conviction', juvenile: true },
    { offense: 'D', year: 2010, outcome: 'conviction', sealed: true },
    { offense: 'E', year: 2011, outcome: 'conviction', expunged: true },
    { offense: 'F', year: 2019, outcome: 'dismissed' },
  ]);
  assert.deepEqual(kept.records.map((r) => r.offense), ['A']);
  assert.equal(kept.excluded, 5);
});
