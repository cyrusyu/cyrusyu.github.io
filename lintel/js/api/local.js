// Demo backend: the whole app in the browser (localStorage, photos in IndexedDB). It enforces the
// same rules as the Supabase backend, in the same words, so demo mode is an honest preview.
import { LISTINGS } from '../data/listings.js';
import { DEMO_APPLICATIONS } from '../data/applicants.js';
import { ME, HOSTS, DEMO_RENTERS, SEED_REVIEWS, SEED_MESSAGES, DEMO_HOST_REPLY } from '../data/demo.js';
import { LISTING_DEFAULTS, RENTER_DEFAULTS, withStandards } from './shapes.js';
import { ApiError, fail } from './errors.js';
import { PHOTO_TYPES, MAX_BYTES, idbPhotoStore } from './photos.js';
import { safeStorage } from '../safeStorage.js';
import { publishErrors, MAX_PHOTOS } from '../rules/listing.js';
import { meetsStandards } from '../rules/screening.js';
import { checkMessageText } from '../rules/messages.js';
import { DEFAULT_COMMISSION_RATE } from '../rules/money.js';
import { buildFoundListing, CITY_CENTERS } from '../foundListing.js';
import { blockedByEarlier, EARLIER_APPLICANT } from '../landlord.js';
import {
  conditionalApprove, giveConsent, runBackgroundCheck, respond, assess, canDecideOnRecord, approve, deny, signLease, withdraw,
} from '../applicationFlow.js';

export const KEY = 'lintel.v2';
const ALL_ATTESTED = { fairHousing: true, vouchers: true, oneYearLease: true, registry: true, smallLandlord: false };
const EDITABLE = Object.keys(LISTING_DEFAULTS);
const OPEN = ['submitted', 'conditional', 'cleared', 'review', 'approved'];

function freshDb(email = 'you@example.com', now = new Date(), signedIn = true) {
  const iso = now.toISOString();
  const verified = LISTINGS.filter((l) => l.verified);
  const listings = verified.map((l, i) => ({
    ...structuredClone(l), ownerId: l.id === 'pa-102' ? ME : HOSTS[i % HOSTS.length].id, status: 'published', photos: [],
    attest: { ...ALL_ATTESTED, smallLandlord: !!l.smallLandlord }, sample: l.id === 'pa-102',
    standards: { incomeMultiple: l.standards.incomeMultiple, minCredit: l.standards.minCredit, maxOccupants: l.standards.maxOccupants, smokingAllowed: l.standards.smokingAllowed },
  }));
  const sample = listings.find((l) => l.id === 'pa-102');
  const renterIds = Object.fromEntries(DEMO_RENTERS.map((r) => [r.displayName, r.id]));
  const applications = DEMO_APPLICATIONS.map((a) => ({
    id: a.id, listingId: a.listingId, renterId: renterIds[a.shared.name], landlordId: ME, receivedAt: a.receivedAt,
    status: 'submitted', consent: false, shared: structuredClone(a.shared), meets: meetsStandards(a.shared, withStandards(sample), sample.rent),
    records: [], demoRecords: structuredClone(a.demoRecords), history: [{ status: 'submitted', at: a.receivedAt }],
  }));
  const threads = SEED_MESSAGES.map((m, i) => ({ id: `t-seed-${i}`, listingId: 'pa-102', renterId: m.renterId, landlordId: ME, createdAt: m.at, lastMessageAt: m.at }));
  return {
    version: 2, seq: 0, signedIn,
    user: { id: ME, email },
    profiles: Object.fromEntries([
      [ME, { id: ME, displayName: email.split('@')[0].replace(/^./, (c) => c.toUpperCase()), about: '', city: 'Palo Alto', avatarUrl: '', createdAt: iso }],
      ...HOSTS.map((p) => [p.id, structuredClone(p)]),
      ...DEMO_RENTERS.map((p) => [p.id, structuredClone(p)]),
    ]),
    renter: { ...structuredClone(RENTER_DEFAULTS), email },
    verifications: {},
    listings,
    found: LISTINGS.filter((l) => !l.verified).map((l) => ({ ...structuredClone(l), ownerId: null, status: 'published', photos: [], addedBy: null })),
    applications,
    threads,
    messages: SEED_MESSAGES.map((m, i) => ({ id: `m-seed-${i}`, threadId: `t-seed-${i}`, senderId: m.renterId, body: m.body, createdAt: m.at })),
    reviews: SEED_REVIEWS.map((r, i) => ({ id: `r-seed-${i}`, ...r })),
    saved: [], searches: [], reports: [], invoices: [],
    settings: { commissionRate: DEFAULT_COMMISSION_RATE },
  };
}

// Keep the saved state only where each top-level part has the right type.
function load(storage, now) {
  const fresh = freshDb(undefined, now);
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return fresh;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || saved.version !== 2) return fresh;
    const out = { ...fresh };
    for (const k of Object.keys(fresh)) {
      const f = fresh[k], s = saved[k];
      if (s === undefined) continue;
      if (Array.isArray(f) ? Array.isArray(s) : (typeof f === 'object' ? s && typeof s === 'object' && !Array.isArray(s) : typeof s === typeof f)) out[k] = s;
    }
    return out;
  } catch {
    return fresh;
  }
}

const clone = (x) => (x === undefined ? x : structuredClone(x));

export function createLocalBackend({ storage = safeStorage(), photos, now = () => new Date() } = {}) {
  const store = photos || idbPhotoStore();
  let db = load(storage, now());
  const listeners = new Set();
  const save = () => { try { storage.setItem(KEY, JSON.stringify(db)); } catch { /* full or blocked: keep going in memory */ } };
  const nextId = (p) => `${p}-${now().getTime().toString(36)}${(db.seq++).toString(36)}`;
  const today = () => now().toISOString().slice(0, 10);
  const authed = () => { if (!db.signedIn) fail('Sign in first.'); return ME; };
  const notify = () => { const s = db.signedIn ? { user: clone(db.user) } : null; for (const cb of listeners) cb(s); };

  const isVerified = (k) => db.verifications[k]?.status === 'verified';
  const profileOut = (id) => {
    const p = db.profiles[id];
    if (!p) return null;
    if (id !== ME) return clone(p);
    return { ...clone(p), identityVerified: isVerified('identity'), ownerVerified: isVerified('identity') && isVerified('ownership') };
  };

  const findListing = (id) => db.listings.find((l) => l.id === id) || db.found.find((l) => l.id === id);
  const listingOut = (l) => {
    if (!l) return null;
    const out = clone(l);
    out.mine = !!db.signedIn && l.ownerId === ME;
    if (l.ownerId !== undefined && l.verified !== false) {
      out.verified = true; out.source = 'lintel'; out.standards = withStandards(l);
      const rs = db.reviews.filter((r) => r.landlordId === l.ownerId);
      out.rating = rs.length ? Math.round((rs.reduce((a, r) => a + r.stars, 0) / rs.length) * 10) / 10 : null;
    }
    if (l.addedBy !== undefined) out.addedByMe = !!db.signedIn && l.addedBy === ME;
    return out;
  };
  const myListing = (id) => {
    const l = db.listings.find((x) => x.id === id);
    if (!l || l.ownerId !== authed()) fail('Listing not found.');
    return l;
  };

  const appOut = (a) => {
    const { demoRecords, ...rest } = clone(a);
    return { ...rest, mine: a.renterId === ME, listing: listingOut(findListing(a.listingId)), renter: profileOut(a.renterId) };
  };
  const getApp = (id) => db.applications.find((a) => a.id === id) || fail('Application not found.');
  const asLandlord = (a) => { if (a.landlordId !== authed()) fail('Only the landlord can do this.'); };
  const asRenter = (a) => { if (a.renterId !== authed()) fail('Only the applicant can do this.'); };
  const queue = (listingId) => db.applications.filter((a) => a.listingId === listingId).sort((x, y) => x.receivedAt.localeCompare(y.receivedAt));

  function allowedReasons(a) {
    const out = [...(a.meets?.reasons || [])];
    if (a.status === 'review' && a.records?.length) {
      out.unshift(`After an individualized assessment of ${a.records.map((r) => `${r.offense} (${r.year})`).join(', ')}: ${a.assessment?.relevance || ''}`.trim());
    }
    if (db.applications.some((o) => o.listingId === a.listingId && o.status === 'leased' && o.id !== a.id)) out.push(EARLIER_APPLICANT);
    return out;
  }

  function lease(a) {
    const l = findListing(a.listingId);
    if (l.status === 'rented') fail('This home is already rented.');
    signLease(a, l, db.settings.commissionRate, now());
    l.status = 'rented';
    db.invoices.push({ id: nextId('inv'), applicationId: a.id, landlordId: a.landlordId, amount: a.commission.amount, rate: a.commission.rate, status: 'pending' });
  }

  function doConditional(a) {
    if (a.status !== 'submitted') fail('Only a new application can get a conditional yes.');
    if (findListing(a.listingId)?.status === 'rented') fail('This home is already rented.');
    const earlier = blockedByEarlier(queue(a.listingId), a);
    if (earlier) fail(`Decide on ${earlier.shared.name} first: they applied earlier and meet your standards.`);
    conditionalApprove(a, now());
    a.consent = a.renterId !== ME; // fictional demo renters say yes on their own
  }

  const guard = (fn) => { try { return fn(); } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(e.message); } };

  const VERBS = {
    // landlord
    reasons: (a) => { asLandlord(a); return allowedReasons(a); },
    conditional: (a) => { asLandlord(a); doConditional(a); },
    check: (a) => { asLandlord(a); guard(() => runBackgroundCheck(a, now())); return a.status; },
    assess: (a, p) => { asLandlord(a); guard(() => assess(a, p || {}, now())); },
    approve: (a) => {
      asLandlord(a);
      if (findListing(a.listingId)?.status === 'rented') fail('This home is already rented.');
      guard(() => approve(a, now()));
    },
    deny: (a, reasons) => {
      asLandlord(a);
      if (!['submitted', 'conditional', 'cleared', 'review'].includes(a.status)) fail('This application is already decided.');
      if (!reasons?.length) fail('Give at least one reason. The renter gets it in writing.');
      if (a.status === 'review' && !canDecideOnRecord(a, now())) fail('Finish the individualized assessment and wait for the renter’s response or the end of the response window.');
      const allowed = allowedReasons(a);
      if (!reasons.every((r) => allowed.includes(r))) fail('You can decline only for the listed reasons.');
      guard(() => deny(a, findListing(a.listingId), reasons, now()));
    },
    skipWindow: (a) => { asLandlord(a); if (a.status !== 'review') fail('No response window is open.'); a.reviewDue = now().toISOString(); },
    signAsDemoRenter: (a) => {
      asLandlord(a);
      if (a.renterId === ME) fail('Only the applicant can do this.');
      if (a.status !== 'approved') fail('Only an approved application can sign a lease.');
      lease(a);
    },
    // renter
    consent: (a) => { asRenter(a); guard(() => giveConsent(a, now())); },
    respond: (a, text) => { asRenter(a); if (!String(text || '').trim()) fail('Write a response first.'); guard(() => respond(a, String(text).slice(0, 4000), now())); },
    sign: (a) => { asRenter(a); if (a.status !== 'approved') fail('Only an approved application can sign a lease.'); lease(a); },
    withdraw: (a) => { asRenter(a); withdraw(a, now()); },
    // demo only: the fictional landlord takes their next step on your application
    demoHost: (a) => {
      asRenter(a);
      if (a.landlordId === ME || !a.landlordId.startsWith('host-')) fail('Only demo landlords act on their own.');
      if (a.status === 'submitted') return doConditional(a);
      if (a.status === 'conditional') {
        if (!a.consent) fail('The landlord is waiting for your consent to the background check.');
        return guard(() => runBackgroundCheck(a, now()));
      }
      if (a.status === 'cleared' || a.status === 'review') return guard(() => approve(a, now()));
      fail('Nothing for the landlord to do now.');
    },
  };

  const api = {
    mode: 'demo',

    // ---- session
    async session() { return db.signedIn ? { user: clone(db.user) } : null; },
    async signIn(email) {
      const e = String(email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail('Enter a valid email address.');
      db = freshDb(e, now(), true);
      save(); notify();
      return { sent: false, signedIn: true };
    },
    async signOut() {
      try { storage.removeItem(KEY); } catch { /* ignore */ }
      await store.clear?.();
      db = freshDb(undefined, now(), false);
      save(); notify();
    },
    onAuth(cb) { listeners.add(cb); return () => listeners.delete(cb); },

    // ---- profiles
    async myProfile() { authed(); return profileOut(ME); },
    async updateProfile(p) {
      authed();
      const me = db.profiles[ME];
      if (p.displayName !== undefined) me.displayName = String(p.displayName).trim().slice(0, 60);
      if (p.about !== undefined) me.about = String(p.about).slice(0, 1000);
      if (p.city !== undefined) me.city = String(p.city).slice(0, 60);
      save();
      return profileOut(ME);
    },
    async publicProfile(id) { return profileOut(id); },
    async uploadAvatar(blob) {
      authed();
      if (!PHOTO_TYPES.includes(blob.type)) fail('Use a JPEG, PNG or WebP photo.');
      if (blob.size > 2 * 1024 * 1024) fail('Profile photos must be under 2 MB.');
      const old = db.profiles[ME].avatarUrl;
      if (old && !old.startsWith('https:')) await store.remove(old);
      db.profiles[ME].avatarUrl = await store.put(blob);
      save();
      return db.profiles[ME].avatarUrl;
    },
    async photoSrc(ref) {
      if (!ref) return '';
      if (/^(https:|data:|blob:)/.test(ref)) return ref;
      return store.url(ref);
    },

    // ---- renter profile and checks (private to you)
    async renterProfile() { authed(); return clone(db.renter); },
    async saveRenterProfile(p) {
      authed();
      const r = { ...structuredClone(RENTER_DEFAULTS), ...clone(p) };
      r.lifestyle = { ...RENTER_DEFAULTS.lifestyle, ...(p.lifestyle || {}) };
      r.share = { ...RENTER_DEFAULTS.share, ...(p.share || {}) };
      r.occupants = Math.min(12, Math.max(1, Number(r.occupants) || 1));
      r.monthlyIncome = Math.max(0, Number(r.monthlyIncome) || 0);
      r.subsidyAmount = Math.max(0, Number(r.subsidyAmount) || 0);
      r.cats = Math.min(5, Math.max(0, Number(r.cats) || 0));
      r.dogs = Math.min(5, Math.max(0, Number(r.dogs) || 0));
      db.renter = r;
      // A changed income needs checking again.
      if (db.verifications.income && db.verifications.income.detail?.monthlyIncome !== r.monthlyIncome) delete db.verifications.income;
      save();
      return clone(r);
    },
    async verifications() { authed(); return clone(db.verifications); },
    async verify(kind) {
      authed();
      const at = now();
      let detail = {}, expiresAt = null;
      if (kind === 'credit') {
        let hsh = 0;
        for (const c of db.user.email) hsh = (hsh * 31 + c.charCodeAt(0)) | 0;
        detail = { score: 660 + (Math.abs(hsh) % 120), bureau: 'Demo Screening Bureau' };
        expiresAt = new Date(at.getTime() + 30 * 864e5).toISOString();
      } else if (kind === 'income') {
        if (!(db.renter.monthlyIncome > 0)) fail('Enter your monthly income first.');
        detail = { monthlyIncome: db.renter.monthlyIncome };
      } else if (!['identity', 'ownership'].includes(kind)) fail(`Unknown check ${kind}`);
      db.verifications[kind] = { status: 'verified', provider: 'demo', detail, verifiedAt: at.toISOString(), expiresAt };
      save();
      return clone(db.verifications[kind]);
    },

    // ---- listings
    async search() {
      const visible = db.listings.filter((l) => l.status === 'published').map(listingOut);
      return [...visible, ...db.found.filter((f) => !f.hidden).map(listingOut)];
    },
    async listing(id) {
      const l = findListing(id);
      if (!l) return null;
      const applied = db.signedIn && db.applications.some((a) => a.listingId === id && a.renterId === ME);
      if (l.status !== 'published' && !(db.signedIn && l.ownerId === ME) && !applied) return null;
      return listingOut(l);
    },
    async myListings() {
      authed();
      return db.listings.filter((l) => l.ownerId === ME).map((l) => ({
        ...listingOut(l),
        applicantCount: db.applications.filter((a) => a.listingId === l.id).length,
        openCount: db.applications.filter((a) => a.listingId === l.id && OPEN.includes(a.status)).length,
      }));
    },
    async saveDraft(d) {
      authed();
      let l = d.id ? myListing(d.id) : null;
      const next = { ...(l ? clone(l) : { ...clone(LISTING_DEFAULTS), id: nextId('mine'), ownerId: ME, status: 'draft', photos: [], createdAt: now().toISOString() }) };
      for (const k of EDITABLE) if (k !== 'photos' && d[k] !== undefined) next[k] = clone(d[k]);
      next.smallLandlord = !!next.attest?.smallLandlord;
      if (next.lat === null || next.lng === null) [next.lat, next.lng] = CITY_CENTERS[next.city] || CITY_CENTERS['Palo Alto'];
      if (next.status === 'rented') fail('This home is rented. Create a new listing to rent it again.');
      if (next.status === 'published') {
        const errors = publishErrors(next, { ownerVerified: l?.sample || (isVerified('identity') && isVerified('ownership')) });
        if (errors.length) throw new ApiError(errors.join(' '), { errors });
      }
      if (l) Object.assign(l, next); else db.listings.push(next);
      save();
      return next.id;
    },
    async publish(id) {
      const l = myListing(id);
      if (l.status === 'rented') fail('This home is rented. Create a new listing to rent it again.');
      const errors = publishErrors(l, { ownerVerified: l.sample || (isVerified('identity') && isVerified('ownership')) });
      if (errors.length) throw new ApiError('This listing can’t be published yet.', { errors });
      l.status = 'published';
      l.postedAt = today();
      save();
    },
    async unpublish(id) {
      const l = myListing(id);
      if (l.status !== 'published') fail('Only a published listing can be taken down.');
      l.status = 'draft';
      save();
    },
    async deleteListing(id) {
      const l = myListing(id);
      if (l.status !== 'draft') fail('Take the listing down before deleting it.');
      if (db.applications.some((a) => a.listingId === id)) fail('This listing has applications, so it is kept for your records.');
      for (const ref of l.photos) await store.remove(ref);
      db.listings = db.listings.filter((x) => x !== l);
      save();
    },
    async uploadPhoto(listingId, blob) {
      const l = myListing(listingId);
      if (!PHOTO_TYPES.includes(blob.type)) fail('Use a JPEG, PNG or WebP photo.');
      if (blob.size > MAX_BYTES) fail('Photos must be under 5 MB.');
      if (l.photos.length >= MAX_PHOTOS) fail('Use at most 10 photos.');
      const ref = await store.put(blob);
      l.photos.push(ref);
      save();
      return ref;
    },
    async removePhoto(listingId, ref) {
      const l = myListing(listingId);
      l.photos = l.photos.filter((p) => p !== ref);
      await store.remove(ref);
      save();
    },
    async setPhotoOrder(listingId, refs) {
      const l = myListing(listingId);
      if (refs.length !== l.photos.length || !refs.every((r) => l.photos.includes(r))) fail('Photo list changed. Reload and try again.');
      l.photos = [...refs];
      save();
    },

    // ---- found links
    async addFound(form) {
      authed();
      const { errors, listing } = buildFoundListing(form, now());
      if (errors.length) throw new ApiError(errors.join(' '), { errors });
      const l = { ...listing, id: nextId('found'), ownerId: null, status: 'published', photos: [], addedBy: ME };
      delete l.addedByMe;
      db.found.unshift(l);
      save();
      return l.id;
    },
    async removeFound(id) {
      authed();
      const f = db.found.find((x) => x.id === id);
      if (!f || f.addedBy !== ME) fail('You can remove only links you added.');
      db.found = db.found.filter((x) => x !== f);
      save();
    },

    // ---- saved
    async saved() { return db.signedIn ? [...db.saved] : []; },
    async toggleSave(id) {
      authed();
      const on = !db.saved.includes(id);
      db.saved = on ? [id, ...db.saved] : db.saved.filter((x) => x !== id);
      save();
      return on;
    },
    async savedSearches() { authed(); return clone(db.searches); },
    async saveSearch(name, filters) {
      authed();
      const n = String(name || '').trim();
      if (!n || n.length > 60) fail('Name the search (up to 60 characters).');
      const s = { id: nextId('search'), name: n, filters: clone(filters), createdAt: now().toISOString(), lastSeenAt: now().toISOString() };
      db.searches.unshift(s);
      save();
      return s.id;
    },
    async deleteSearch(id) { authed(); db.searches = db.searches.filter((s) => s.id !== id); save(); },

    // ---- applications
    async apply(listingId) {
      authed();
      const l = db.listings.find((x) => x.id === listingId);
      if (!l || l.status !== 'published') fail('This home is not taking applications.');
      if (l.ownerId === ME) fail('You can’t apply to your own listing.');
      const existing = db.applications.find((a) => a.listingId === listingId && a.renterId === ME && !['denied', 'withdrawn'].includes(a.status));
      if (existing) return existing.id;
      if (!['identity', 'credit', 'income'].every(isVerified)) fail('Verify your ID, credit and income in your renter profile first.');
      const p = db.renter;
      if (!p.fullName.trim()) fail('Add your full name to your renter profile first.');
      const optional = {};
      if (p.share.employer && p.employer.trim()) optional.employer = p.employer.trim();
      for (const k of ['schedule', 'social', 'guests', 'about']) if (p.share[k] && String(p.lifestyle[k] || '').trim()) optional[k] = String(p.lifestyle[k]).slice(0, 400);
      if (p.share.wfh) optional.wfh = p.lifestyle.wfh ? 'Works from home' : 'Works on site';
      const cred = db.verifications.credit.detail;
      const shared = {
        name: p.fullName.trim(), identityVerified: true, incomeVerified: true, monthlyIncome: db.verifications.income.detail.monthlyIncome,
        creditScore: cred.score, bureau: cred.bureau, occupants: p.occupants, moveIn: p.moveIn, pets: { cats: p.cats, dogs: p.dogs },
        smoker: p.smoker, subsidy: p.subsidy, subsidyAmount: p.subsidyAmount, altProofOfPayment: p.altProofOfPayment, optional,
      };
      const at = now().toISOString();
      const a = {
        id: nextId('app'), listingId, renterId: ME, landlordId: l.ownerId, receivedAt: at, status: 'submitted', consent: false,
        shared, meets: meetsStandards(shared, withStandards(l), l.rent), records: [], demoRecords: [], history: [{ status: 'submitted', at }],
      };
      db.applications.push(a);
      save();
      return a.id;
    },
    async myApplications() {
      authed();
      return db.applications.filter((a) => a.renterId === ME).sort((x, y) => y.receivedAt.localeCompare(x.receivedAt)).map(appOut);
    },
    async applicantsFor(listingId) {
      myListing(listingId);
      return queue(listingId).map(appOut);
    },
    async act(appId, verb, payload) {
      authed();
      const a = getApp(appId);
      const fn = VERBS[verb] || fail(`Unknown action ${verb}`);
      const out = fn(a, payload);
      save();
      return clone(out);
    },

    // ---- messages
    async threads() {
      authed();
      return db.threads.filter((t) => t.renterId === ME || t.landlordId === ME)
        .sort((x, y) => y.lastMessageAt.localeCompare(x.lastMessageAt))
        .map((t) => {
          const msgs = db.messages.filter((m) => m.threadId === t.id);
          const last = msgs[msgs.length - 1];
          return { ...clone(t), listing: listingOut(findListing(t.listingId)), other: profileOut(t.renterId === ME ? t.landlordId : t.renterId), role: t.renterId === ME ? 'renter' : 'landlord', last: last ? { body: last.body, mine: last.senderId === ME, createdAt: last.createdAt } : null };
        });
    },
    async messages(threadId) {
      authed();
      const t = db.threads.find((x) => x.id === threadId);
      if (!t || (t.renterId !== ME && t.landlordId !== ME)) fail('Conversation not found.');
      return db.messages.filter((m) => m.threadId === threadId).map((m) => ({ ...clone(m), mine: m.senderId === ME }));
    },
    async send({ listingId, threadId, body }) {
      authed();
      const text = String(body || '').trim();
      if (!text) fail('Write a message first.');
      if (text.length > 2000) fail('Messages can be up to 2,000 characters.');
      let t;
      if (threadId) {
        t = db.threads.find((x) => x.id === threadId);
        if (!t || (t.renterId !== ME && t.landlordId !== ME)) fail('Conversation not found.');
      } else {
        const l = db.listings.find((x) => x.id === listingId && x.status === 'published');
        if (!l) fail('This home is not taking messages.');
        if (l.ownerId === ME) fail('Reply from your inbox.');
        t = db.threads.find((x) => x.listingId === listingId && x.renterId === ME);
        if (!t) { t = { id: nextId('t'), listingId, renterId: ME, landlordId: l.ownerId, createdAt: now().toISOString(), lastMessageAt: now().toISOString() }; db.threads.push(t); }
      }
      if (t.landlordId === ME) {
        const [f] = checkMessageText(text);
        if (f) throw new ApiError(`Not sent: “${f.phrase}” asks about ${f.trait}. ${f.why}`, { code: 'fair_housing' });
      }
      const at = now().toISOString();
      db.messages.push({ id: nextId('m'), threadId: t.id, senderId: ME, body: text, createdAt: at });
      t.lastMessageAt = at;
      if (t.renterId === ME && t.landlordId.startsWith('host-') && !db.messages.some((m) => m.threadId === t.id && m.senderId === t.landlordId)) {
        db.messages.push({ id: nextId('m'), threadId: t.id, senderId: t.landlordId, body: DEMO_HOST_REPLY, createdAt: at });
      }
      save();
      return t.id;
    },

    // ---- reviews and reports
    async reviewsFor(userId) {
      return db.reviews.filter((r) => r.landlordId === userId).sort((x, y) => y.createdAt.localeCompare(x.createdAt))
        .map((r) => ({ ...clone(r), author: profileOut(r.renterId) }));
    },
    async addReview({ landlordId, stars, body }) {
      authed();
      if (!db.applications.some((a) => a.renterId === ME && a.landlordId === landlordId && a.status === 'leased')) fail('You can review a landlord after signing a lease with them.');
      if (db.reviews.some((r) => r.renterId === ME && r.landlordId === landlordId)) fail('You already reviewed this landlord.');
      const s = Number(stars);
      if (!(Number.isInteger(s) && s >= 1 && s <= 5)) fail('Choose 1 to 5 stars.');
      const r = { id: nextId('r'), landlordId, renterId: ME, stars: s, body: String(body || '').slice(0, 1000), createdAt: now().toISOString() };
      db.reviews.push(r);
      save();
      return r.id;
    },
    async report({ targetType, targetId, reason }) {
      authed();
      if (!String(reason || '').trim()) fail('Tell us what’s wrong.');
      db.reports.push({ id: nextId('rep'), targetType, targetId, reason: String(reason).slice(0, 2000), createdAt: now().toISOString() });
      save();
    },
  };
  return api;
}
