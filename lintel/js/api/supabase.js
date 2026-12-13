// Live backend on Supabase. The browser holds only the publishable key; every rule that matters
// (who may read what, application order, fair-housing checks, money limits) runs in the database.
import { rowToListing, listingToRow, foundToListing, rowToApplication, rowToRenter, renterToRow, rowToProfile } from './shapes.js';
import { ApiError, fail } from './errors.js';
import { PHOTO_TYPES, MAX_BYTES } from './photos.js';
import { MAX_PHOTOS } from '../rules/listing.js';
import { buildFoundListing } from '../foundListing.js';

const UNIQUE = '23505';

function toApiError(error, uniqueMessage) {
  if (!error) return null;
  if (error.code === UNIQUE && uniqueMessage) return new ApiError(uniqueMessage);
  const msg = String(error.message || 'Something went wrong. Try again.');
  const parts = msg.split(' | ');
  return new ApiError(parts.length > 1 ? 'This listing can’t be published yet.' : msg, { errors: parts, code: error.code });
}
const ok = ({ data, error }, uniqueMessage) => { if (error) throw toApiError(error, uniqueMessage); return data; };

const camel = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
const ext = (blob) => ({ 'image/png': 'png', 'image/webp': 'webp' }[blob.type] || 'jpg');
const rand = () => Math.random().toString(36).slice(2, 8);
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s));

export function createSupabaseBackend(sb) {
  let me = null;
  const uid = async () => {
    const { data } = await sb.auth.getSession();
    me = data.session?.user?.id ?? null;
    return me;
  };
  const need = async () => (await uid()) || fail('Sign in first.');
  const rpc = async (fn, args) => ok(await sb.rpc(fn, args));
  const profilesById = async (ids) => {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return {};
    const rows = ok(await sb.from('profiles').select('*').in('id', unique));
    return Object.fromEntries(rows.map((r) => [r.id, rowToProfile(r)]));
  };
  const ratings = async (ownerIds) => {
    const unique = [...new Set(ownerIds.filter(Boolean))];
    if (!unique.length) return {};
    const rows = ok(await sb.from('reviews').select('landlord_id, stars').in('landlord_id', unique));
    const acc = {};
    for (const r of rows) (acc[r.landlord_id] ||= []).push(r.stars);
    return Object.fromEntries(Object.entries(acc).map(([k, xs]) => [k, Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10]));
  };
  const storagePath = (bucket, url) => { const i = url.indexOf(`/${bucket}/`); return i < 0 ? null : decodeURIComponent(url.slice(i + bucket.length + 2)); };
  const ownListing = async (id) => {
    const me = await need();
    const row = ok(await sb.from('listings').select('*').eq('id', id).maybeSingle());
    if (!row || row.owner_id !== me) fail('Listing not found.');
    return row;
  };
  const historyFor = async (ids) => {
    if (!ids.length) return {};
    const rows = ok(await sb.from('application_events').select('application_id, status, note, at').in('application_id', ids).order('at'));
    const out = {};
    for (const r of rows) (out[r.application_id] ||= []).push({ status: r.status, at: r.at, ...(r.note ? { note: r.note } : {}) });
    return out;
  };

  const RPC_VERBS = {
    reasons: (id) => rpc('app_allowed_denial_reasons', { p_id: id }),
    conditional: (id) => rpc('app_conditional', { p_id: id }),
    consent: (id) => rpc('app_consent', { p_id: id }),
    assess: (id, p) => rpc('app_assess', { p_id: id, p_assessment: p || {} }),
    respond: (id, text) => rpc('app_respond', { p_id: id, p_text: text }),
    approve: (id) => rpc('app_approve', { p_id: id }),
    deny: (id, reasons) => rpc('app_deny', { p_id: id, p_reasons: reasons || [] }),
    sign: (id) => rpc('app_sign_lease', { p_id: id }),
    withdraw: (id) => rpc('app_withdraw', { p_id: id }),
    async check(id) {
      const { data, error } = await sb.functions.invoke('screening', { body: { application_id: id } });
      if (!error) return data.status;
      // Without the screening function deployed, demo checks still run in the database.
      const settings = ok(await sb.from('app_settings').select('demo_checks').single());
      if (settings.demo_checks) return rpc('app_run_check', { p_id: id });
      let msg = error.message;
      try { msg = (await error.context?.json())?.error || msg; } catch { /* keep message */ }
      throw new ApiError(msg);
    },
  };

  return {
    mode: 'live',

    // ---- session
    async session() {
      const { data } = await sb.auth.getSession();
      const u = data.session?.user;
      me = u?.id ?? null;
      return u ? { user: { id: u.id, email: u.email } } : null;
    },
    async signIn(email) {
      const e = String(email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail('Enter a valid email address.');
      const redirect = `${location.origin}${location.pathname}`;
      ok(await sb.auth.signInWithOtp({ email: e, options: { emailRedirectTo: redirect } }));
      return { sent: true, signedIn: false };
    },
    async signOut() { ok(await sb.auth.signOut()); me = null; },
    onAuth(cb) {
      const { data } = sb.auth.onAuthStateChange((_event, s) => {
        me = s?.user?.id ?? null;
        cb(s?.user ? { user: { id: s.user.id, email: s.user.email } } : null);
      });
      return () => data.subscription.unsubscribe();
    },

    // ---- profiles
    async myProfile() { const id = await need(); return rowToProfile(ok(await sb.from('profiles').select('*').eq('id', id).single())); },
    async updateProfile(p) {
      const id = await need();
      const row = {};
      if (p.displayName !== undefined) row.display_name = String(p.displayName).trim().slice(0, 60);
      if (p.about !== undefined) row.about = String(p.about).slice(0, 1000);
      if (p.city !== undefined) row.city = String(p.city).slice(0, 60);
      if (Object.keys(row).length) ok(await sb.from('profiles').update(row).eq('id', id));
      return this.myProfile();
    },
    async publicProfile(id) { return rowToProfile(ok(await sb.from('profiles').select('*').eq('id', id).maybeSingle())); },
    async uploadAvatar(blob) {
      const id = await need();
      if (!PHOTO_TYPES.includes(blob.type)) fail('Use a JPEG, PNG or WebP photo.');
      if (blob.size > 2 * 1024 * 1024) fail('Profile photos must be under 2 MB.');
      const old = ok(await sb.from('profiles').select('avatar_url').eq('id', id).single()).avatar_url;
      const path = `${id}/avatar-${Date.now().toString(36)}${rand()}.${ext(blob)}`;
      ok(await sb.storage.from('avatars').upload(path, blob, { contentType: blob.type, upsert: false }));
      const url = sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
      ok(await sb.from('profiles').update({ avatar_url: url }).eq('id', id));
      const oldPath = old && storagePath('avatars', old);
      if (oldPath) await sb.storage.from('avatars').remove([oldPath]);
      return url;
    },
    async photoSrc(ref) { return ref || ''; },

    // ---- renter profile and checks
    async renterProfile() {
      const id = await need();
      const row = ok(await sb.from('renter_profiles').select('*').eq('user_id', id).maybeSingle());
      const p = rowToRenter(row);
      if (!p.email) p.email = (await sb.auth.getUser()).data.user?.email || '';
      return p;
    },
    async saveRenterProfile(p) {
      const id = await need();
      ok(await sb.from('renter_profiles').upsert({ user_id: id, ...renterToRow(p) }));
      return this.renterProfile();
    },
    async verifications() {
      await need();
      const rows = ok(await sb.from('verifications').select('*'));
      return Object.fromEntries(rows.map((r) => [r.kind, { status: r.status, provider: r.provider, detail: camel(r.detail), verifiedAt: r.verified_at, expiresAt: r.expires_at }]));
    },
    async verify(kind) {
      await need();
      const { data, error } = await sb.rpc('demo_verify', { p_kind: kind });
      if (!error) return { status: data.status, provider: data.provider, detail: camel(data.detail), verifiedAt: data.verified_at, expiresAt: data.expires_at };
      if (!/Demo checks are turned off/.test(error.message)) throw toApiError(error);
      if (kind === 'identity') {
        const res = await sb.functions.invoke('identity-session', { body: {} });
        if (res.error) fail('ID verification isn’t available right now. Try again later.');
        return { status: 'pending', redirect: res.data.url };
      }
      fail('This check needs a screening company, which isn’t connected yet.');
    },

    // ---- listings
    async search() {
      const me = await uid();
      const [rows, found] = await Promise.all([
        sb.from('listings').select('*').eq('status', 'published').order('published_at', { ascending: false }).limit(500).then(ok),
        sb.from('found_listings').select('*').eq('hidden', false).order('created_at', { ascending: false }).limit(200).then(ok),
      ]);
      const stars = await ratings(rows.map((r) => r.owner_id));
      return [...rows.map((r) => ({ ...rowToListing(r, me), rating: stars[r.owner_id] ?? null })), ...found.map((r) => foundToListing(r, me))];
    },
    async listing(id) {
      if (!isUuid(id)) return null;
      const me = await uid();
      const row = ok(await sb.from('listings').select('*').eq('id', id).maybeSingle());
      if (row) return { ...rowToListing(row, me), rating: (await ratings([row.owner_id]))[row.owner_id] ?? null };
      const f = ok(await sb.from('found_listings').select('*').eq('id', id).maybeSingle());
      return f ? foundToListing(f, me) : null;
    },
    async myListings() {
      const me = await need();
      const rows = ok(await sb.from('listings').select('*').eq('owner_id', me).order('updated_at', { ascending: false }));
      const apps = ok(await sb.from('applications').select('listing_id, status').eq('landlord_id', me));
      const open = ['submitted', 'conditional', 'cleared', 'review', 'approved'];
      return rows.map((r) => ({
        ...rowToListing(r, me),
        applicantCount: apps.filter((a) => a.listing_id === r.id).length,
        openCount: apps.filter((a) => a.listing_id === r.id && open.includes(a.status)).length,
      }));
    },
    async saveDraft(d) {
      await need();
      const row = listingToRow(d);
      if (d.id) {
        ok(await sb.from('listings').update(row).eq('id', d.id).select('id').single());
        return d.id;
      }
      return ok(await sb.from('listings').insert(row).select('id').single()).id;
    },
    async publish(id) { await ownListing(id); ok(await sb.from('listings').update({ status: 'published' }).eq('id', id)); },
    async unpublish(id) { await ownListing(id); ok(await sb.from('listings').update({ status: 'draft' }).eq('id', id)); },
    async deleteListing(id) {
      const row = await ownListing(id);
      if (row.status !== 'draft') fail('Take the listing down before deleting it.');
      const n = ok(await sb.from('applications').select('id', { count: 'exact', head: false }).eq('listing_id', id)).length;
      if (n) fail('This listing has applications, so it is kept for your records.');
      ok(await sb.from('listings').delete().eq('id', id));
      const paths = row.photos.map((u) => storagePath('listing-photos', u)).filter(Boolean);
      if (paths.length) await sb.storage.from('listing-photos').remove(paths);
    },
    async uploadPhoto(listingId, blob) {
      const row = await ownListing(listingId);
      if (!PHOTO_TYPES.includes(blob.type)) fail('Use a JPEG, PNG or WebP photo.');
      if (blob.size > MAX_BYTES) fail('Photos must be under 5 MB.');
      if (row.photos.length >= MAX_PHOTOS) fail('Use at most 10 photos.');
      const path = `${row.owner_id}/${listingId}/${Date.now().toString(36)}${rand()}.${ext(blob)}`;
      ok(await sb.storage.from('listing-photos').upload(path, blob, { contentType: blob.type, upsert: false }));
      const url = sb.storage.from('listing-photos').getPublicUrl(path).data.publicUrl;
      ok(await sb.from('listings').update({ photos: [...row.photos, url] }).eq('id', listingId));
      return url;
    },
    async removePhoto(listingId, url) {
      const row = await ownListing(listingId);
      ok(await sb.from('listings').update({ photos: row.photos.filter((p) => p !== url) }).eq('id', listingId));
      const path = storagePath('listing-photos', url);
      if (path) await sb.storage.from('listing-photos').remove([path]);
    },
    async setPhotoOrder(listingId, urls) {
      const row = await ownListing(listingId);
      if (urls.length !== row.photos.length || !urls.every((u) => row.photos.includes(u))) fail('Photo list changed. Reload and try again.');
      ok(await sb.from('listings').update({ photos: urls }).eq('id', listingId));
    },

    // ---- found links
    async addFound(form) {
      await need();
      const { errors } = buildFoundListing(form);
      if (errors.length) throw new ApiError(errors.join(' '), { errors });
      const row = {
        url: new URL(String(form.url).trim()).href, title: String(form.title).trim().slice(0, 80), rent: Number(form.rent),
        beds: Number(form.beds) || 0, type: form.type === 'room' ? 'room' : 'entire', city: form.city || 'Palo Alto', available_from: form.availableFrom || null,
      };
      return ok(await sb.from('found_listings').insert(row).select('id').single()).id;
    },
    async removeFound(id) { await need(); ok(await sb.from('found_listings').delete().eq('id', id)); },

    // ---- saved
    async saved() {
      if (!(await uid())) return [];
      return ok(await sb.from('saved_listings').select('item_id').order('created_at', { ascending: false })).map((r) => r.item_id);
    },
    async toggleSave(id) {
      await need();
      if (!isUuid(id)) fail('That home is no longer listed.');
      const had = ok(await sb.from('saved_listings').select('item_id').eq('item_id', id)).length > 0;
      if (had) ok(await sb.from('saved_listings').delete().eq('item_id', id));
      else ok(await sb.from('saved_listings').insert({ item_id: id }));
      return !had;
    },
    async savedSearches() {
      await need();
      return ok(await sb.from('saved_searches').select('*').order('created_at', { ascending: false }))
        .map((r) => ({ id: r.id, name: r.name, filters: r.filters, createdAt: r.created_at, lastSeenAt: r.last_seen_at }));
    },
    async saveSearch(name, filters) {
      await need();
      const n = String(name || '').trim();
      if (!n || n.length > 60) fail('Name the search (up to 60 characters).');
      return ok(await sb.from('saved_searches').insert({ name: n, filters }).select('id').single()).id;
    },
    async deleteSearch(id) { await need(); ok(await sb.from('saved_searches').delete().eq('id', id)); },

    // ---- applications
    async apply(listingId) { await need(); return rpc('apply_to_listing', { p_listing: listingId }); },
    async myApplications() {
      const me = await need();
      const rows = ok(await sb.from('applications').select('*, listing:listings(*)').eq('renter_id', me).order('received_at', { ascending: false }));
      const hist = await historyFor(rows.map((r) => r.id));
      return rows.map((r) => ({ ...rowToApplication({ ...r, history: hist[r.id] }, me), listing: r.listing ? rowToListing(r.listing, me) : null }));
    },
    async applicantsFor(listingId) {
      const me = await need();
      const listingRow = await ownListing(listingId);
      const rows = ok(await sb.from('applications').select('*').eq('listing_id', listingId).order('received_at'));
      const [people, hist] = await Promise.all([profilesById(rows.map((r) => r.renter_id)), historyFor(rows.map((r) => r.id))]);
      const listing = rowToListing(listingRow, me);
      return rows.map((r) => ({ ...rowToApplication({ ...r, history: hist[r.id] }, me), listing, renter: people[r.renter_id] || null }));
    },
    async act(appId, verb, payload) {
      await need();
      const fn = RPC_VERBS[verb];
      if (!fn) fail(['skipWindow', 'signAsDemoRenter', 'demoHost'].includes(verb) ? 'That’s only available in demo mode.' : `Unknown action ${verb}`);
      return fn(appId, payload);
    },

    // ---- messages
    async threads() {
      const me = await need();
      const rows = ok(await sb.from('threads').select('*').order('last_message_at', { ascending: false }));
      if (!rows.length) return [];
      const ids = rows.map((t) => t.id);
      const [listings, people, msgs] = await Promise.all([
        sb.from('listings').select('*').in('id', [...new Set(rows.map((t) => t.listing_id))]).then(ok),
        profilesById(rows.map((t) => (t.renter_id === me ? t.landlord_id : t.renter_id))),
        sb.from('messages').select('thread_id, sender_id, body, created_at').in('thread_id', ids).order('created_at', { ascending: false }).limit(500).then(ok),
      ]);
      const byId = Object.fromEntries(listings.map((l) => [l.id, rowToListing(l, me)]));
      return rows.map((t) => {
        const last = msgs.find((m) => m.thread_id === t.id);
        return {
          id: t.id, listingId: t.listing_id, renterId: t.renter_id, landlordId: t.landlord_id, createdAt: t.created_at, lastMessageAt: t.last_message_at,
          listing: byId[t.listing_id] || null, other: people[t.renter_id === me ? t.landlord_id : t.renter_id] || null,
          role: t.renter_id === me ? 'renter' : 'landlord', last: last ? { body: last.body, mine: last.sender_id === me, createdAt: last.created_at } : null,
        };
      });
    },
    async messages(threadId) {
      const me = await need();
      return ok(await sb.from('messages').select('*').eq('thread_id', threadId).order('created_at'))
        .map((m) => ({ id: m.id, threadId: m.thread_id, senderId: m.sender_id, body: m.body, createdAt: m.created_at, mine: m.sender_id === me }));
    },
    async send({ listingId, threadId, body }) {
      await need();
      return rpc('send_message', { p_listing: listingId || null, p_thread: threadId || null, p_body: body });
    },

    // ---- reviews and reports
    async reviewsFor(userId) {
      const rows = ok(await sb.from('reviews').select('*').eq('landlord_id', userId).order('created_at', { ascending: false }));
      const people = await profilesById(rows.map((r) => r.renter_id));
      return rows.map((r) => ({ id: r.id, landlordId: r.landlord_id, renterId: r.renter_id, stars: r.stars, body: r.body, createdAt: r.created_at, author: people[r.renter_id] || null }));
    },
    async addReview({ landlordId, stars, body }) {
      await need();
      return ok(await sb.rpc('add_review', { p_landlord: landlordId, p_stars: Number(stars), p_body: body || '' }), 'You already reviewed this landlord.');
    },
    async report({ targetType, targetId, reason }) {
      await need();
      if (!String(reason || '').trim()) fail('Tell us what’s wrong.');
      ok(await sb.from('reports').insert({ target_type: targetType, target_id: String(targetId), reason: String(reason).slice(0, 2000) }));
    },
  };
}
