import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterListings, sortListings, distanceMiles, commuteMinutes, DEFAULT_FILTERS } from '../js/search.js';
import { PLACES } from '../js/data/places.js';
import { LISTINGS } from '../js/data/listings.js';

const base = {
  rent: 3000, deposit: 3000, appFee: 40, beds: 1, baths: 1, sqft: 600, type: 'entire',
  availableFrom: '2027-01-01', leaseMonths: [12], cats: false, dogs: 'none', laundry: 'shared',
  parking: false, ev: false, ac: false, dishwasher: false, utilitiesIncluded: false, furnished: false,
  stepFree: false, rating: 4.5, verified: true, lat: 37.4433, lng: -122.1650, postedAt: '2026-12-01',
};
const L = (id, over = {}) => ({ ...base, id, ...over });
const ids = (xs) => xs.map((x) => x.id);
const F = (over) => ({ ...DEFAULT_FILTERS, ...over });

test('default filters keep everything', () => {
  const xs = [L('a'), L('b', { verified: false, rating: null })];
  assert.deepEqual(ids(filterListings(xs, DEFAULT_FILTERS)), ['a', 'b']);
});

test('blank strings mean no limit', () => {
  const xs = [L('a'), L('b', { rent: 9000 })];
  assert.deepEqual(ids(filterListings(xs, F({ maxRent: '', minBeds: '', near: { place: '', miles: '' } }))), ['a', 'b']);
});

test('price, beds, baths, size', () => {
  const xs = [L('a'), L('b', { rent: 3200, beds: 2, baths: 2, sqft: 900 })];
  assert.deepEqual(ids(filterListings(xs, F({ maxRent: 3000 }))), ['a']);
  assert.deepEqual(ids(filterListings(xs, F({ minRent: 3100 }))), ['b']);
  assert.deepEqual(ids(filterListings(xs, F({ minBeds: 2 }))), ['b']);
  assert.deepEqual(ids(filterListings(xs, F({ minBaths: '2' }))), ['b']);
  assert.deepEqual(ids(filterListings(xs, F({ minSqft: 700 }))), ['b']);
});

test('dogs: "any" needs a listing that allows any dog; "small" accepts small or any', () => {
  const xs = [L('none'), L('small', { dogs: 'small' }), L('any', { dogs: 'any' })];
  assert.deepEqual(ids(filterListings(xs, F({ dogs: 'any' }))), ['any']);
  assert.deepEqual(ids(filterListings(xs, F({ dogs: 'small' }))), ['small', 'any']);
});

test('yes/no amenities only filter when switched on', () => {
  const xs = [L('a'), L('b', { ev: true, furnished: true, stepFree: true, cats: true })];
  assert.deepEqual(ids(filterListings(xs, F({ ev: true }))), ['b']);
  assert.deepEqual(ids(filterListings(xs, F({ cats: true, furnished: true, stepFree: true }))), ['b']);
});

test('laundry in unit', () => {
  const xs = [L('a'), L('b', { laundry: 'unit' })];
  assert.deepEqual(ids(filterListings(xs, F({ laundry: 'unit' }))), ['b']);
  assert.deepEqual(ids(filterListings(xs, F({ laundry: 'any' }))), ['a', 'b']);
});

test('verified only, rating, room type, lease length', () => {
  const xs = [L('a', { type: 'room', leaseMonths: [3, 6, 12] }), L('b', { verified: false, rating: null })];
  assert.deepEqual(ids(filterListings(xs, F({ verifiedOnly: true }))), ['a']);
  assert.deepEqual(ids(filterListings(xs, F({ minRating: 4 }))), ['a']);
  assert.deepEqual(ids(filterListings(xs, F({ type: 'entire' }))), ['b']);
  assert.deepEqual(ids(filterListings(xs, F({ leaseMonths: 6 }))), ['a']);
});

test('available by a date', () => {
  const xs = [L('a'), L('b', { availableFrom: '2027-03-01' })];
  assert.deepEqual(ids(filterListings(xs, F({ availableBy: '2027-02-01' }))), ['a']);
});

test('max deposit and max application fee', () => {
  const xs = [L('a'), L('b', { deposit: 1500, appFee: 0 })];
  assert.deepEqual(ids(filterListings(xs, F({ maxDeposit: 2000 }))), ['b']);
  assert.deepEqual(ids(filterListings(xs, F({ maxAppFee: 0 }))), ['b']);
});

test('near a place within miles', () => {
  const far = L('far', { lat: 37.3947, lng: -122.15 }); // Deer Creek, ~3.5 mi from Caltrain
  const xs = [L('near'), far];
  assert.deepEqual(ids(filterListings(xs, F({ near: { place: 'caltrain-pa', miles: 1 } }))), ['near']);
});

test('free-text search matches title, address and city', () => {
  const xs = [L('a', { title: 'Sunny studio', address: '1 Oak St', city: 'Palo Alto' }), L('b', { title: 'Garden 2BR', address: '9 Elm', city: 'Menlo Park' })];
  assert.deepEqual(ids(filterListings(xs, F({ q: 'menlo' }))), ['b']);
  assert.deepEqual(ids(filterListings(xs, F({ q: '  ' }))), ['a', 'b']);
});

test('distance and commute estimates', () => {
  const caltrain = PLACES.find((p) => p.id === 'caltrain-pa');
  const deer = PLACES.find((p) => p.id === 'tesla-deer-creek');
  const d = distanceMiles(caltrain, deer);
  assert.ok(d > 2.5 && d < 4.5, `got ${d}`);
  const c = commuteMinutes(3);
  assert.ok(c.bike > c.drive);
  assert.equal(typeof c.transit, 'number');
});

test('sort by price and newest and distance', () => {
  const xs = [L('a', { rent: 3500, postedAt: '2026-12-01' }), L('b', { rent: 2500, postedAt: '2026-12-10', lat: 37.40, lng: -122.15 })];
  assert.deepEqual(ids(sortListings(xs, 'price-asc')), ['b', 'a']);
  assert.deepEqual(ids(sortListings(xs, 'price-desc')), ['a', 'b']);
  assert.deepEqual(ids(sortListings(xs, 'newest')), ['b', 'a']);
  assert.deepEqual(ids(sortListings(xs, 'distance', 'tesla-deer-creek')), ['b', 'a']);
  assert.deepEqual(ids(xs), ['a', 'b'], 'does not mutate input');
});

test('sample data is well formed and legal', () => {
  assert.ok(LISTINGS.length >= 16);
  assert.ok(LISTINGS.some((l) => !l.verified));
  for (const l of LISTINGS) {
    assert.ok(l.deposit <= l.rent * (l.smallLandlord ? 2 : 1), `${l.id} deposit`);
    assert.ok(l.appFee <= 62.02, `${l.id} fee`);
    if (!l.verified) assert.match(l.sourceUrl, /^https:\/\//, `${l.id} source`);
  }
  assert.equal(new Set(LISTINGS.map((l) => l.id)).size, LISTINGS.length);
});
