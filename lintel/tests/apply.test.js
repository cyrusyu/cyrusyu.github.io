import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshState } from '../js/store.js';
import { readyToApply, sharedSnapshot, createApplication } from '../js/apply.js';
import { buildFoundListing } from '../js/foundListing.js';
import { LISTINGS } from '../js/data/listings.js';

const verifiedPassport = () => {
  const s = freshState();
  const p = s.passport;
  p.name = 'Cyrus';
  p.identity = { status: 'verified' };
  p.credit = { status: 'verified', score: 720, bureau: 'TransUnion (demo)' };
  p.income = { status: 'verified', monthlyIncome: 9000, employer: 'Engineering intern' };
  p.lifestyle = { schedule: 'Night owl', social: 'Quiet', wfh: true, guests: 'Rarely', about: 'Hi' };
  return s;
};

test('cannot apply until ID, credit and income are verified', () => {
  const s = freshState();
  assert.equal(!!readyToApply(s.passport), false);
  assert.equal(!!readyToApply(verifiedPassport().passport), true);
});

test('optional fields are withheld unless the renter turns sharing on', () => {
  const s = verifiedPassport();
  assert.deepEqual(sharedSnapshot(s.passport).optional, {});
  s.passport.share.employer = true;
  s.passport.share.schedule = true;
  assert.deepEqual(sharedSnapshot(s.passport).optional, { employer: 'Engineering intern', schedule: 'Night owl' });
});

test('snapshot carries no protected-trait fields and no email', () => {
  const snap = sharedSnapshot(verifiedPassport().passport);
  for (const k of ['race', 'religion', 'children', 'age', 'disability', 'nationality', 'email', 'maritalStatus']) assert.equal(k in snap, false, k);
});

test('createApplication records time received and standards result, and is idempotent', () => {
  const s = verifiedPassport();
  const l = LISTINGS.find((x) => x.id === 'pa-101');
  const a = createApplication(s, l, new Date('2026-12-13T10:00:00Z'));
  assert.equal(a.receivedAt, '2026-12-13T10:00:00.000Z');
  assert.equal(a.meets.meets, true);
  assert.equal(a.mine, true);
  const again = createApplication(s, l, new Date('2026-12-13T11:00:00Z'));
  assert.equal(again, a);
});

test('found listing: needs an https link, a title and rent', () => {
  assert.ok(buildFoundListing({ url: 'not a link', title: 'x', rent: 2000, city: 'Palo Alto' }).errors.length);
  assert.ok(buildFoundListing({ url: 'http://sfbay.craigslist.org/x', title: 'x', rent: 2000, city: 'Palo Alto' }).errors.length);
  assert.ok(buildFoundListing({ url: 'https://sfbay.craigslist.org/x', title: '', rent: 0, city: 'Palo Alto' }).errors.length >= 2);
});

test('found listing is unverified and knows its source', () => {
  const { listing, errors } = buildFoundListing({ url: 'https://www.facebook.com/marketplace/item/123/', title: 'Room', rent: '1900', beds: '1', city: 'Menlo Park' }, new Date('2026-12-13T00:00:00Z'));
  assert.deepEqual(errors, []);
  assert.equal(listing.verified, false);
  assert.equal(listing.source, 'facebook');
  assert.equal(listing.rent, 1900);
  assert.equal(listing.standards, null);
  assert.ok(Math.abs(listing.lat - 37.45) < 0.05);
  assert.equal(buildFoundListing({ url: 'https://sfbay.craigslist.org/pen/apa/1.html', title: 'A', rent: 1, city: 'Palo Alto' }).listing.source, 'craigslist');
  assert.equal(buildFoundListing({ url: 'https://example.com/a', title: 'A', rent: 1, city: 'Palo Alto' }).listing.source, 'other');
});
