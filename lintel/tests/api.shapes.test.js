import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowToListing, listingToRow, foundToListing, rowToApplication, renterToRow, rowToRenter } from '../js/api/shapes.js';

test('a database listing row becomes the client listing shape and back', () => {
  const row = {
    id: 'u1', owner_id: 'o1', status: 'published', title: 'T', description: 'D', address: 'A', city: 'Palo Alto', lat: 37.4, lng: -122.1,
    type: 'entire', beds: 1, baths: '1.0', sqft: 600, rent: '3000.00', deposit: '3000.00', app_fee: '30.00', available_from: '2027-01-01',
    lease_months: [12], cats: true, dogs: 'small', laundry: 'unit', parking: true, ev: false, ac: true, dishwasher: true,
    utilities_included: false, furnished: false, step_free: true, income_multiple: '2.5', min_credit: 640, max_occupants: 3,
    smoking_allowed: false, small_landlord: false, attest: { fairHousing: true }, photos: ['https://x/p.jpg'],
    created_at: '2026-12-01T00:00:00Z', published_at: '2026-12-02T00:00:00Z',
  };
  const l = rowToListing(row, 'o1');
  assert.equal(l.rent, 3000);
  assert.equal(l.baths, 1);
  assert.equal(l.verified, true);
  assert.equal(l.mine, true);
  assert.equal(l.postedAt, '2026-12-02');
  assert.deepEqual(l.standards, { incomeMultiple: 2.5, minCredit: 640, maxOccupants: 3, smokingAllowed: false, petsAllowed: { cats: true, dogs: true } });
  const back = listingToRow(l);
  assert.equal(back.app_fee, 30);
  assert.equal(back.income_multiple, 2.5);
  assert.equal(back.step_free, true);
  assert.equal(back.owner_id, undefined, 'the owner is set by the database');
  assert.equal(back.status, undefined, 'status changes go through publish()');
});

test('a found link becomes an unverified listing', () => {
  const l = foundToListing({ id: 'f1', url: 'https://www.facebook.com/marketplace/item/1/', title: '1BR', rent: '2400', beds: 1, type: 'entire', city: 'Menlo Park', created_at: '2026-12-10T00:00:00Z' });
  assert.equal(l.verified, false);
  assert.equal(l.source, 'facebook');
  assert.equal(l.standards, null);
  assert.ok(l.lat && l.lng);
});

test('application and renter profile rows map both ways', () => {
  const a = rowToApplication({ id: 'a', listing_id: 'l', renter_id: 'r', landlord_id: 'o', received_at: 't', status: 'review', consent: true,
    snapshot: { name: 'N' }, meets: { meets: true, reasons: [] }, records: [], excluded_count: 1, review_due: 'd', response: null,
    assessment: null, notice: null, stopped_at: null, commission: null }, 'r');
  assert.equal(a.shared.name, 'N');
  assert.equal(a.excludedCount, 1);
  assert.equal(a.mine, true);
  const r = rowToRenter({ full_name: 'X', monthly_income: '9000.00', subsidy_amount: '0', occupants: 2, move_in: null, budget: null, cats: 0, dogs: 1, lifestyle: {}, share: { about: true } });
  assert.equal(r.monthlyIncome, 9000);
  assert.equal(r.lifestyle.schedule, '');
  assert.equal(renterToRow(r).monthly_income, 9000);
  assert.equal(renterToRow(r).move_in, null);
});

import { validateConfig, readConfig } from '../js/config.js';

test('setup refuses a service_role key and accepts a publishable key', () => {
  const jwt = (role) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`;
  assert.deepEqual(validateConfig('https://abc.supabase.co', jwt('anon')), []);
  assert.ok(validateConfig('https://abc.supabase.co', jwt('service_role')).some((e) => /service_role/.test(e)));
  assert.ok(validateConfig('https://abc.supabase.co', 'sb_secret_abcdefghijklmnopqrstuvwxyz').some((e) => /secret/.test(e)));
  assert.ok(validateConfig('http://abc.supabase.co', 'sb_publishable_abcdefghijklmnopqrstuvwxyz').some((e) => /https/.test(e)));
  const store = new Map();
  const st = { getItem: (k) => store.get(k) ?? null };
  assert.equal(readConfig(st).live, false);
  store.set('lintel.config', JSON.stringify({ url: 'https://abc.supabase.co', key: 'sb_publishable_x' }));
  assert.equal(readConfig(st).live, true);
});
