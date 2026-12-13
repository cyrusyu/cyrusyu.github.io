import { loadState, saveState } from './store.js';
import { LISTINGS } from './data/listings.js';
import { h } from './ui.js';
import * as home from './views/home.js';
import * as search from './views/search.js';
import * as listing from './views/listing.js';
import * as passport from './views/passport.js';
import * as applications from './views/applications.js';
import * as found from './views/found.js';
import * as landlord from './views/landlord.js';
import * as legal from './views/legal.js';

const state = loadState(localStorage);
const root = document.getElementById('main');
const nav = document.getElementById('nav');

const ctx = {
  state,
  save: () => saveState(localStorage, state),
  go: (hash) => { location.hash = hash; },
  rerender: () => route(),
  allListings: () => [...state.myListings, ...LISTINGS, ...state.foundListings],
  listingById: (id) => ctx.allListings().find((l) => l.id === id),
};

const ROUTES = [
  [/^#?\/?$/, home, null],
  [/^#\/search$/, search, 'renter'],
  [/^#\/listing\/([\w-]+)$/, listing, 'renter'],
  [/^#\/passport$/, passport, 'renter'],
  [/^#\/applications$/, applications, 'renter'],
  [/^#\/found$/, found, 'renter'],
  [/^#\/landlord(?:\/(new|listing)(?:\/([\w-]+))?)?$/, landlord, 'landlord'],
  [/^#\/legal$/, legal, null],
];

function renderNav(hash) {
  const link = (href, text) => h('a', { href, 'aria-current': hash === href || (href !== '#/' && hash.startsWith(href + '/')) ? 'page' : null }, text);
  const renter = [link('#/search', 'Find a place'), link('#/passport', 'Renter profile'), link('#/applications', 'Applications'), link('#/found', 'Add a listing you found')];
  const owner = [link('#/landlord', 'Dashboard'), link('#/landlord/new', 'New listing')];
  const isLandlord = state.role === 'landlord';
  nav.replaceChildren(...(isLandlord ? owner : renter), h('a', {
    href: isLandlord ? '#/search' : '#/landlord', class: 'switch',
    onclick: () => { state.role = isLandlord ? 'renter' : 'landlord'; ctx.save(); },
  }, isLandlord ? 'Switch to renting' : 'Switch to landlord'));
}

function route() {
  const hash = location.hash || '#/';
  for (const [re, view, role] of ROUTES) {
    const m = hash.match(re);
    if (!m) continue;
    if (role && state.role !== role) { state.role = role; ctx.save(); }
    renderNav(hash);
    root.replaceChildren();
    view.render(root, ctx, ...m.slice(1));
    return;
  }
  ctx.go('#/');
}

let lastHash = location.hash;
window.addEventListener('hashchange', () => {
  route();
  if (location.hash !== lastHash) { window.scrollTo(0, 0); root.focus({ preventScroll: true }); }
  lastHash = location.hash;
});
route();
