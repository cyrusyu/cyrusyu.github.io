import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalBackend, KEY } from '../js/api/local.js';
import { memoryPhotoStore } from '../js/api/photos.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
};
let clock = new Date('2026-12-13T10:00:00Z');
const make = (storage = memStorage()) => createLocalBackend({ storage, photos: memoryPhotoStore(), now: () => clock });

async function verifiedRenter(api, income = 12000) {
  await api.saveRenterProfile({ ...(await api.renterProfile()), fullName: 'Casey Lee', monthlyIncome: income, occupants: 1,
    lifestyle: { schedule: 'Early riser', social: '', wfh: true, guests: '', about: '' }, share: { schedule: true, wfh: true } });
  for (const k of ['identity', 'credit', 'income']) await api.verify(k);
}

const goodDraft = {
  title: 'Bright 1BR near Cal Ave', address: '12 Example Ln', city: 'Palo Alto', lat: 37.43, lng: -122.14,
  rent: 3000, deposit: 3000, appFee: 30, beds: 1, baths: 1, sqft: 600, type: 'entire', description: 'Quiet, sunny, laundry in unit.',
  standards: { incomeMultiple: 3, minCredit: 650, maxOccupants: 2, smokingAllowed: false },
  attest: { fairHousing: true, vouchers: true, oneYearLease: true, registry: true, smallLandlord: false },
};

test('demo mode signs you in and your profile round-trips', async () => {
  const api = make();
  assert.equal(api.mode, 'demo');
  const s = await api.session();
  assert.ok(s.user.id);
  await api.updateProfile({ displayName: 'Casey', about: 'Intern at a car company.', city: 'Palo Alto' });
  const me = await api.myProfile();
  assert.equal(me.displayName, 'Casey');
  assert.equal((await api.publicProfile(me.id)).about, 'Intern at a car company.');
  assert.equal(me.identityVerified, false, 'badges are earned, not typed');
  await api.updateProfile({ identityVerified: true });
  assert.equal((await api.myProfile()).identityVerified, false);
});

test('search shows sample homes and pasted-in links, but not drafts', async () => {
  const api = make();
  const all = await api.search();
  assert.ok(all.some((l) => l.verified) && all.some((l) => !l.verified));
  const id = await api.saveDraft({ ...goodDraft, title: 'My draft' });
  assert.ok(!(await api.search()).some((l) => l.id === id));
  assert.ok((await api.myListings()).some((l) => l.id === id && l.status === 'draft'));
});

test('publishing needs verification, commitments, legal money terms and fair wording', async () => {
  const api = make();
  const id = await api.saveDraft({ ...goodDraft, description: 'Great for a single professional. No section 8.', deposit: 9000 });
  const err = await api.publish(id).catch((e) => e);
  assert.ok(err.errors.includes('Verify your ID and ownership before publishing.'));
  assert.ok(err.errors.some((e) => /deposit/.test(e)));
  assert.ok(err.errors.some((e) => /^Rewrite “single professional”/.test(e)));
  assert.ok(err.errors.some((e) => /^Rewrite “No section 8”/i.test(e)));
  await api.verify('identity');
  await api.verify('ownership');
  assert.equal((await api.myProfile()).ownerVerified, true);
  await api.saveDraft({ ...goodDraft, id });
  await api.publish(id);
  const l = await api.listing(id);
  assert.equal(l.status, 'published');
  assert.ok((await api.search()).some((x) => x.id === id));
  // editing a published listing re-checks it
  await assert.rejects(api.saveDraft({ ...goodDraft, id, description: 'Adults only.' }), /Rewrite “Adults only”/);
});

test('photos upload, show and can be removed (at most 10)', async () => {
  const api = make();
  const id = await api.saveDraft(goodDraft);
  const ref = await api.uploadPhoto(id, new Blob(['x'], { type: 'image/jpeg' }));
  assert.deepEqual((await api.listing(id)).photos, [ref]);
  assert.ok(await api.photoSrc(ref));
  await api.removePhoto(id, ref);
  assert.deepEqual((await api.listing(id)).photos, []);
  for (let i = 0; i < 10; i++) await api.uploadPhoto(id, new Blob(['x'], { type: 'image/png' }));
  await assert.rejects(api.uploadPhoto(id, new Blob(['x'], { type: 'image/png' })), /10 photos/);
  await assert.rejects(api.uploadPhoto(id, new Blob(['x'], { type: 'image/gif' })), /JPEG, PNG or WebP/);
});

test('applying needs ID, credit and income checks; the landlord sees only the snapshot', async () => {
  const api = make();
  const target = (await api.search()).find((l) => l.verified && !l.mine && l.rent <= 3500);
  await assert.rejects(api.apply(target.id), /Verify your ID, credit and income/);
  await verifiedRenter(api);
  const appId = await api.apply(target.id);
  assert.equal(await api.apply(target.id), appId, 'applying twice returns the same application');
  const [mine] = (await api.myApplications()).filter((a) => a.id === appId);
  assert.equal(mine.shared.name, 'Casey Lee');
  assert.deepEqual(mine.shared.optional, { schedule: 'Early riser', wfh: 'Works from home' });
  assert.equal(mine.shared.budget, undefined);
  assert.equal(mine.listing.id, target.id);
});

test('the full landlord flow on the sample listing follows California order and ends in a lease', async () => {
  const api = make();
  const mine = (await api.myListings()).find((l) => l.sample);
  const queue = await api.applicantsFor(mine.id);
  assert.equal(queue.length, 4);
  const [jordan, riley, sam, alex] = queue;
  await assert.rejects(api.act(sam.id, 'conditional'), /applied earlier/);
  await assert.rejects(api.act(alex.id, 'deny', ['Because I said so']), /only for the listed reasons/);
  assert.deepEqual(await api.act(alex.id, 'reasons'), ['Monthly income is below 3× the renter’s share of rent.', 'Credit score is below 650.']);
  await api.act(alex.id, 'deny', ['Credit score is below 650.']);
  // Sam has a record: assess, wait or get a response, then decide
  await api.act(jordan.id, 'conditional');
  await api.act(riley.id, 'conditional');
  await api.act(sam.id, 'conditional');
  assert.equal(await api.act(sam.id, 'check'), 'review');
  await assert.rejects(api.act(sam.id, 'deny', (await api.act(sam.id, 'reasons')).slice(0, 1)), /individualized assessment/);
  await api.act(sam.id, 'assess', { nature: 'DUI', timeSince: '10 years', rehabilitation: 'Completed program', relevance: 'Not related to tenancy' });
  await api.act(sam.id, 'skipWindow');
  const samReasons = await api.act(sam.id, 'reasons');
  assert.match(samReasons[0], /^After an individualized assessment of DUI \(2016\): Not related to tenancy$/);
  assert.equal(await api.act(riley.id, 'check'), 'cleared', 'arrests and juvenile records are dropped');
  assert.equal((await api.applicantsFor(mine.id)).find((a) => a.id === riley.id).excludedCount, 2);
  await api.act(jordan.id, 'check');
  await api.act(jordan.id, 'approve');
  await api.act(jordan.id, 'signAsDemoRenter');
  const after = await api.applicantsFor(mine.id);
  assert.equal(after.find((a) => a.id === jordan.id).status, 'leased');
  assert.equal(after.find((a) => a.id === jordan.id).commission.amount, 276);
  assert.equal((await api.listing(mine.id)).status, 'rented');
  assert.ok((await api.act(riley.id, 'reasons')).includes('The home was rented to an applicant who applied earlier.'));
  await api.act(riley.id, 'deny', ['The home was rented to an applicant who applied earlier.']);
  const denied = (await api.applicantsFor(mine.id)).find((a) => a.id === riley.id);
  assert.match(denied.notice, /Notice of adverse action/);
  assert.match(denied.notice, /free copy of your report/);
});

test('a renter takes their own application through consent, response and lease', async () => {
  const api = make();
  await verifiedRenter(api);
  const target = (await api.search()).find((l) => l.verified && !l.mine && l.rent <= 3500);
  const id = await api.apply(target.id);
  await api.act(id, 'demoHost'); // the fictional host gives a conditional yes
  await assert.rejects(api.act(id, 'demoHost'), /consent/);
  await api.act(id, 'consent');
  await api.act(id, 'demoHost'); // check runs (clean), then
  await api.act(id, 'demoHost'); // approved
  await assert.rejects(api.act(id, 'approve'), /Only the landlord/);
  await api.act(id, 'sign');
  assert.equal((await api.myApplications()).find((a) => a.id === id).status, 'leased');
  await api.addReview({ landlordId: target.ownerId, stars: 5, body: 'Fast and fair.' });
  await assert.rejects(api.addReview({ landlordId: target.ownerId, stars: 4, body: 'Again' }), /already reviewed/);
  assert.ok((await api.reviewsFor(target.ownerId)).some((r) => r.body === 'Fast and fair.'));
});

test('messages: one thread per home, and landlords can’t ask about protected traits', async () => {
  const api = make();
  const target = (await api.search()).find((l) => l.verified && !l.mine);
  const t = await api.send({ listingId: target.id, body: 'Hi! Is parking included?' });
  assert.equal(await api.send({ listingId: target.id, body: 'Also, is it quiet?' }), t);
  const msgs = await api.messages(t);
  assert.ok(msgs.filter((m) => m.mine).length === 2);
  // as the landlord of the sample listing, reply to a demo renter thread
  const sample = (await api.myListings()).find((l) => l.sample);
  const hostThread = (await api.threads()).find((x) => x.listingId === sample.id);
  await assert.rejects(api.send({ threadId: hostThread.id, body: 'Do you have kids?' }), /familial/i);
  await api.send({ threadId: hostThread.id, body: 'Happy to show it Saturday.' });
  assert.ok((await api.messages(hostThread.id)).some((m) => m.body === 'Happy to show it Saturday.'));
});

test('saved homes, saved searches, found links and reports', async () => {
  const api = make();
  const [a] = await api.search();
  assert.equal(await api.toggleSave(a.id), true);
  assert.deepEqual(await api.saved(), [a.id]);
  assert.equal(await api.toggleSave(a.id), false);
  const sid = await api.saveSearch('Under $3k', { maxRent: 3000 });
  assert.equal((await api.savedSearches())[0].filters.maxRent, 3000);
  await api.deleteSearch(sid);
  assert.equal((await api.savedSearches()).length, 0);
  await assert.rejects(api.addFound({ url: 'http://x.com', title: 'x', rent: 1 }), /https/);
  const fid = await api.addFound({ url: 'https://sfbay.craigslist.org/pen/apa/d/x/1.html', title: '1BR', rent: 2500, city: 'Palo Alto', beds: 1 });
  assert.equal((await api.search()).find((l) => l.id === fid).source, 'craigslist');
  await api.report({ targetType: 'found_listing', targetId: fid, reason: 'Looks like a scam' });
});

test('state survives a reload, and corrupt storage starts fresh', async () => {
  const storage = memStorage();
  const api = make(storage);
  await api.updateProfile({ displayName: 'Persisted' });
  assert.equal((await make(storage).myProfile()).displayName, 'Persisted');
  storage.setItem(KEY, '{not json');
  assert.ok((await make(storage).search()).length > 5);
  storage.setItem(KEY, JSON.stringify({ version: 2, listings: 'nope' }));
  assert.ok((await make(storage).search()).length > 5);
});

test('signing out clears local data; signing in starts fresh', async () => {
  const storage = memStorage();
  const api = make(storage);
  let seen = null;
  api.onAuth((s) => { seen = s; });
  await api.updateProfile({ displayName: 'Gone soon' });
  await api.signOut();
  assert.equal(await api.session(), null);
  assert.equal(seen, null);
  await api.signIn('new@example.com');
  assert.equal((await api.session()).user.email, 'new@example.com');
  assert.notEqual((await api.myProfile()).displayName, 'Gone soon');
});
