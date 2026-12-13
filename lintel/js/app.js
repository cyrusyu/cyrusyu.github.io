// App shell: header, tab bar, router and the shared context every view receives.
import { createApi } from './api/index.js';
import { h, icon, avatar, toast, sheet, field, errorText } from './ui.js';
import { DEFAULT_FILTERS } from './search.js';
import { PLACES } from './data/places.js';
import { LANDLORD_CITIES } from './landlord.js';
import * as explore from './views/explore.js';
import * as listing from './views/listing.js';
import * as saved from './views/saved.js';
import * as inbox from './views/inbox.js';
import * as applications from './views/applications.js';
import * as renter from './views/renter.js';
import * as profile from './views/profile.js';
import * as host from './views/host.js';
import * as wizard from './views/wizard.js';
import * as applicants from './views/applicants.js';
import * as found from './views/found.js';
import * as legal from './views/legal.js';
import * as setup from './views/setup.js';

const root = document.getElementById('main');
const top = document.getElementById('top');
const tabbar = document.getElementById('tabbar');
// Sticky offsets follow the real header and category bar heights, which change with layout and text size.
const measure = new ResizeObserver((entries) => {
  for (const e of entries) document.documentElement.style.setProperty('--top-h', `${e.target.offsetHeight}px`);
});
measure.observe(top);
const FILTER_KEY = 'lintel.filters';

function loadFilters() {
  try { return { ...structuredClone(DEFAULT_FILTERS), ...JSON.parse(sessionStorage.getItem(FILTER_KEY) || '{}') }; } catch { return structuredClone(DEFAULT_FILTERS); }
}

const ctx = {
  api: null, session: null, me: null, saved: new Set(), hostCount: 0, avatarSrc: '',
  filters: loadFilters(), category: 'all', sort: 'recommended',
  toast,
  go: (hash) => { if (location.hash === hash) route(); else location.hash = hash; },
  rerender: () => route(),
  setFilters(f) { ctx.filters = f; try { sessionStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* ignore */ } },
  async refresh() {
    ctx.session = await ctx.api.session();
    if (ctx.session) {
      const [me, sv, mine] = await Promise.all([ctx.api.myProfile().catch(() => null), ctx.api.saved(), ctx.api.myListings().catch(() => [])]);
      ctx.me = me; ctx.saved = new Set(sv); ctx.hostCount = mine.length;
      ctx.avatarSrc = me?.avatarUrl ? await ctx.api.photoSrc(me.avatarUrl) : '';
    } else { ctx.me = null; ctx.saved = new Set(); ctx.hostCount = 0; ctx.avatarSrc = ''; }
  },
  // Returns true when signed in; otherwise opens the sign-in sheet.
  requireSignIn(why) {
    if (ctx.session) return true;
    signInSheet(why);
    return false;
  },
  async toggleSave(id, btn) {
    if (!ctx.requireSignIn('Sign in to save homes.')) return;
    try {
      const on = await ctx.api.toggleSave(id);
      on ? ctx.saved.add(id) : ctx.saved.delete(id);
      if (btn) { btn.setAttribute('aria-pressed', String(on)); btn.classList.remove('pop'); void btn.offsetWidth; if (on) btn.classList.add('pop'); }
      toast(on ? 'Saved' : 'Removed from saved');
    } catch (e) { toast(errorText(e)); }
  },
  heart(id) {
    const on = ctx.saved.has(id);
    return h('button', { class: 'heart-btn heart', type: 'button', 'aria-pressed': String(on), 'aria-label': 'Save this home',
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); ctx.toggleSave(id, e.currentTarget); },
      html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/></svg>' });
  },
};
window.__lintel = ctx; // handy in the console; holds no secrets

function signInSheet(why) {
  const email = h('input', { type: 'email', autocomplete: 'email', required: true, autofocus: true, placeholder: 'you@example.com' });
  const err = h('p', { class: 'err', role: 'alert' });
  const body = h('div');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    try {
      const r = await ctx.api.signIn(email.value);
      if (r.signedIn) { s.close(); await ctx.refresh(); toast('Signed in'); route(); }
      else body.replaceChildren(h('div', { class: 'empty', style: 'padding:24px 0' }, icon('chat'), h('h2', {}, 'Check your email'), h('p', {}, `We sent a sign-in link to ${email.value.trim()}. Open it on this device to finish.`)));
    } catch (ex) { err.textContent = errorText(ex); }
  } },
  why ? h('p', { class: 'muted', style: 'margin-top:16px' }, why) : null,
  field('Email', email, ctx.api.mode === 'demo' ? 'Demo mode: you’re signed in right away, and everything stays in this browser.' : 'We’ll email you a link. No password needed.'),
  err,
  h('button', { class: 'btn block', style: 'margin-top:20px' }, 'Continue'),
  h('p', { class: 'small muted', style: 'margin-top:16px' }, 'By continuing you agree to use Lintel within fair-housing law. ', h('a', { href: '#/legal', onclick: () => s.close() }, 'What that means')));
  body.append(form);
  const s = sheet({ title: 'Log in or sign up', body });
}

// ---- header
const searchFields = () => {
  const f = ctx.filters;
  const place = PLACES.find((p) => p.id === f.near?.place);
  const where = h('input', { type: 'search', list: 'where-list', placeholder: 'City or place', value: place ? place.name : f.q || '', 'aria-label': 'Where' });
  const when = h('input', { type: 'date', value: f.availableBy || '', 'aria-label': 'Move in by' });
  const budget = h('input', { type: 'number', inputmode: 'numeric', min: 0, step: 50, placeholder: 'Max rent', value: f.maxRent || '', 'aria-label': 'Budget' });
  const list = h('datalist', { id: 'where-list' }, ...LANDLORD_CITIES.map((c) => h('option', { value: c })), ...PLACES.map((p) => h('option', { value: p.name })));
  const apply = () => {
    const w = where.value.trim();
    const p = PLACES.find((x) => x.name.toLowerCase() === w.toLowerCase());
    const next = { ...ctx.filters, availableBy: when.value, maxRent: budget.value };
    if (p) { next.near = { place: p.id, miles: '3' }; next.q = ''; ctx.sort = 'distance'; }
    else { next.q = w; next.near = { place: '', miles: '' }; if (ctx.sort === 'distance') ctx.sort = 'recommended'; }
    ctx.setFilters(next);
    ctx.go('#/');
  };
  return { where, when, budget, list, apply };
};

function header() {
  const s = searchFields();
  const pill = h('form', { class: 'pill-search', role: 'search', onsubmit: (e) => { e.preventDefault(); s.apply(); } },
    h('label', {}, h('span', { class: 'k' }, 'Where'), s.where),
    h('label', {}, h('span', { class: 'k' }, 'Move in by'), s.when),
    h('label', {}, h('span', { class: 'k' }, 'Budget'), s.budget),
    s.list,
    h('button', { class: 'go', 'aria-label': 'Search' }, icon('search', 'sm')));
  const f = ctx.filters;
  const summary = [f.near?.place ? PLACES.find((p) => p.id === f.near.place)?.name : f.q || 'Anywhere near Palo Alto'];
  const mini = h('button', { class: 'pill-mini', type: 'button', onclick: () => searchSheet() }, icon('search'),
    h('span', {}, h('b', {}, summary[0]), h('span', {}, [f.availableBy ? `Move in by ${f.availableBy}` : 'Any move-in date', f.maxRent ? `up to $${f.maxRent}` : 'any budget'].join(', '))));

  const menuWrap = h('div', { style: 'position:relative' });
  const menuBtn = h('button', { class: 'menu-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Account menu' },
    icon('menu', 'sm'), avatar(ctx.me, '', ctx.avatarSrc));
  menuBtn.onclick = (e) => {
    e.stopPropagation();
    const open = menuWrap.querySelector('.menu');
    if (open) { open.remove(); menuBtn.setAttribute('aria-expanded', 'false'); return; }
    const a = (href, text) => h('a', { href, role: 'menuitem' }, text);
    const m = h('div', { class: 'menu', role: 'menu' },
      ...(ctx.session ? [
        a('#/inbox', 'Messages'), a('#/applications', 'Applications'), a('#/saved', 'Saved'), h('hr'),
        a('#/host', 'Your listings'), a('#/host/new', 'Create a listing'), a('#/found', 'Add a listing you found'), h('hr'),
        a('#/profile', 'Profile'), a('#/renter', 'Renter profile and checks'), a('#/setup', 'Backend and setup'),
        h('button', { role: 'menuitem', type: 'button', onclick: signOut }, 'Log out'),
      ] : [
        h('button', { role: 'menuitem', type: 'button', onclick: () => signInSheet() }, 'Log in or sign up'), h('hr'),
        a('#/host/new', 'List your place'), a('#/legal', 'Fair housing and the law'),
      ]));
    menuWrap.append(m);
    menuBtn.setAttribute('aria-expanded', 'true');
    setTimeout(() => document.addEventListener('click', () => { m.remove(); menuBtn.setAttribute('aria-expanded', 'false'); }, { once: true }));
  };
  menuWrap.append(menuBtn);

  top.replaceChildren(h('div', { class: 'top-in' },
    h('a', { class: 'logo', href: '#/', 'aria-label': 'Lintel home', html: '<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="3" y="5" width="22" height="4.5" rx="1.2" fill="currentColor"/><path d="M8 25V12.5h12V25" fill="none" stroke="currentColor" stroke-width="3"/></svg><span>lintel</span>' }),
    h('div', {}, pill, mini),
    h('div', { class: 'top-right' },
      h('a', { class: 'textbtn', href: ctx.hostCount ? '#/host' : '#/host/new' }, ctx.hostCount ? 'Your listings' : 'List your place'),
      menuWrap,
      ctx.api.mode === 'demo' ? h('a', { class: 'mode-pill', href: '#/setup', title: 'Data stays in this browser. Connect Supabase to go live.' }, 'Demo') : null)));
}

function searchSheet() {
  const s = searchFields();
  const sh = sheet({
    title: 'Search', body: h('form', { id: 'ssf', onsubmit: (e) => { e.preventDefault(); sh.close(); s.apply(); } },
      field('Where', s.where, 'A city, or a place you commute to'), s.list, field('Move in by', s.when), field('Budget per month', s.budget)),
    foot: [h('button', { class: 'link', type: 'button', onclick: () => { s.where.value = ''; s.when.value = ''; s.budget.value = ''; } }, 'Clear all'), h('button', { class: 'btn', form: 'ssf' }, icon('search', 'sm'), 'Search')],
  });
}

async function signOut() {
  await ctx.api.signOut();
  await ctx.refresh();
  toast(ctx.api.mode === 'demo' ? 'Logged out. Demo data in this browser was cleared.' : 'Logged out');
  ctx.go('#/');
}

function tabs(hash) {
  const hosting = ctx.hostCount > 0 && !ctx.session ? false : ctx.hostCount > 0;
  const t = (href, ic, text, match) => h('a', { href, 'aria-current': match ? 'page' : null }, icon(ic), text);
  tabbar.replaceChildren(
    t('#/', 'search', 'Explore', hash === '#/' || hash.startsWith('#/listing')),
    t('#/saved', 'heart', 'Saved', hash.startsWith('#/saved')),
    hosting ? t('#/host', 'key', 'Listings', hash.startsWith('#/host')) : t('#/applications', 'doc', 'Applications', hash.startsWith('#/applications')),
    t('#/inbox', 'chat', 'Inbox', hash.startsWith('#/inbox')),
    t(ctx.session ? '#/profile' : '#/signin', 'user', ctx.session ? 'Profile' : 'Log in', hash.startsWith('#/profile') || hash.startsWith('#/renter') || hash.startsWith('#/u/')));
}

const ROUTES = [
  [/^#?\/?$/, explore],
  [/^#\/listing\/([\w-]+)$/, listing],
  [/^#\/saved$/, saved, true],
  [/^#\/inbox(?:\/([\w-]+))?$/, inbox, true],
  [/^#\/applications$/, applications, true],
  [/^#\/renter$/, renter, true],
  [/^#\/profile$/, profile, true],
  [/^#\/u\/([\w-]+)$/, profile],
  [/^#\/host$/, host, true],
  [/^#\/host\/new$/, wizard, true],
  [/^#\/host\/edit\/([\w-]+)$/, wizard, true],
  [/^#\/host\/listing\/([\w-]+)$/, applicants, true],
  [/^#\/found$/, found],
  [/^#\/legal$/, legal],
  [/^#\/setup$/, setup],
];

let seq = 0;
async function route() {
  const hash = location.hash || '#/';
  if (hash === '#/signin') { history.replaceState(null, '', '#/'); signInSheet(); return route(); }
  const my = ++seq;
  header();
  tabs(hash);
  document.body.classList.remove('wizard', 'has-bar');
  for (const [re, view, needsAuth] of ROUTES) {
    const m = hash.match(re);
    if (!m) continue;
    const page = h('div');
    if (needsAuth && !ctx.session) {
      page.append(h('div', { class: 'page narrow' }, h('div', { class: 'empty' }, icon('user'), h('h2', {}, 'Log in to continue'), h('p', {}, 'You need an account for this page. In demo mode it takes one tap and stays in this browser.'), h('button', { class: 'btn', onclick: () => signInSheet() }, 'Log in or sign up'))));
      root.replaceChildren(page);
      return;
    }
    try {
      await view.render(page, ctx, ...m.slice(1).map((x) => x && decodeURIComponent(x)));
    } catch (e) {
      console.error(e);
      page.replaceChildren(h('div', { class: 'page narrow' }, h('div', { class: 'empty' }, icon('alert'), h('h2', {}, 'This page didn’t load'), h('p', {}, errorText(e)), h('a', { class: 'btn quiet', href: '#/' }, 'Back to explore'))));
    }
    if (my !== seq) return; // a newer navigation won
    root.replaceChildren(page);
    return;
  }
  ctx.go('#/');
}

let lastHash = location.hash;
window.addEventListener('hashchange', async () => {
  const sameBase = (a, b) => a.split('/').slice(0, 2).join('/') === b.split('/').slice(0, 2).join('/') && a.startsWith('#/inbox');
  await route();
  if (!sameBase(location.hash, lastHash)) { window.scrollTo(0, 0); root.focus({ preventScroll: true }); }
  lastHash = location.hash;
});

(async () => {
  try {
    ctx.api = await createApi();
  } catch (e) {
    console.error(e);
    const { createLocalBackend } = await import('./api/local.js');
    ctx.api = createLocalBackend();
    toast('Couldn’t reach the backend, so Lintel is running in demo mode.');
  }
  await ctx.refresh();
  ctx.api.onAuth(async () => { await ctx.refresh(); route(); });
  await route();
})();
