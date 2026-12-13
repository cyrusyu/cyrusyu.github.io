import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLandlordListing, denialReasons, queueFor, emptyListingForm } from '../js/landlord.js';

const good = () => ({ ...emptyListingForm(), title: 'Bright 1BR', address: '1 Oak St', city: 'Palo Alto', rent: '3000', deposit: '3000', appFee: '30', beds: '1', baths: '1', sqft: '600', description: 'Quiet street, near Caltrain.', availableFrom: '2027-01-01',
  attest: { fairHousing: true, vouchers: true, oneYearLease: true, registry: true, smallLandlord: false } });

test('a clean listing publishes', () => {
  const r = buildLandlordListing(good(), { verified: true }, new Date('2026-12-13T00:00:00Z'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.flags, []);
  assert.equal(r.listing.verified, true);
  assert.equal(r.listing.rent, 3000);
  assert.equal(r.listing.standards.incomeMultiple, 3);
  assert.equal(r.listing.mine, true);
});

test('discriminatory wording in title or description blocks publishing', () => {
  const f = good(); f.description = 'Great for a single professional. No section 8.';
  const r = buildLandlordListing(f, { verified: true });
  assert.equal(r.listing, null);
  assert.equal(r.flags.length, 3);
});

test('deposit above one month is refused unless small landlord', () => {
  const f = good(); f.deposit = '4500';
  assert.equal(buildLandlordListing(f, { verified: true }).listing, null);
  f.attest.smallLandlord = true;
  assert.ok(buildLandlordListing(f, { verified: true }).listing);
});

test('every attestation is required, and the landlord must be verified', () => {
  const f = good(); f.attest.vouchers = false;
  assert.equal(buildLandlordListing(f, { verified: true }).listing, null);
  assert.equal(buildLandlordListing(good(), { verified: false }).listing, null);
});

test('standards: credit floor between 300 and 850, income multiple at most 3', () => {
  const f = good(); f.minCredit = '900';
  assert.equal(buildLandlordListing(f, { verified: true }).listing, null);
  const g = good(); g.incomeMultiple = '4';
  assert.equal(buildLandlordListing(g, { verified: true }).listing, null);
});

test('denial reasons come only from unmet standards, an assessed record, or an earlier applicant', () => {
  const app = { status: 'submitted', meets: { meets: false, reasons: ['Credit score is below 650.'] } };
  assert.deepEqual(denialReasons(app), ['Credit score is below 650.', 'The home was rented to an applicant who applied earlier.']);
  const ok = { status: 'submitted', meets: { meets: true, reasons: [] } };
  assert.deepEqual(denialReasons(ok), ['The home was rented to an applicant who applied earlier.']);
  const rec = { status: 'review', meets: { meets: true, reasons: [] }, records: [{ offense: 'DUI', year: 2016 }], assessment: { relevance: 'Shows risk to other residents' } };
  assert.ok(denialReasons(rec)[0].includes('DUI (2016)'));
});

test('queue is in the order received, whatever order applications are stored in', () => {
  const apps = [
    { id: 'b', listingId: 'x', receivedAt: '2026-12-11T00:00:00Z' },
    { id: 'a', listingId: 'x', receivedAt: '2026-12-10T00:00:00Z' },
    { id: 'c', listingId: 'y', receivedAt: '2026-12-09T00:00:00Z' },
  ];
  assert.deepEqual(queueFor(apps, 'x').map((a) => a.id), ['a', 'b']);
});

import { blockedByEarlier } from '../js/landlord.js';

test('cannot skip ahead of an earlier applicant who meets the standards and is still waiting', () => {
  const q = [
    { id: 'a', status: 'submitted', meets: { meets: true } },
    { id: 'b', status: 'submitted', meets: { meets: false } },
    { id: 'c', status: 'submitted', meets: { meets: true } },
  ];
  assert.equal(blockedByEarlier(q, q[0]), null);
  assert.equal(blockedByEarlier(q, q[2]).id, 'a');
  q[0].status = 'denied';
  assert.equal(blockedByEarlier(q, q[2]), null, 'b does not block: it does not meet standards');
});
