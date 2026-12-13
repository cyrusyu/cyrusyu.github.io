// Explore: categories, a photo-first grid beside a map with price pins, and a filters sheet.
import { h, icon, sheet, field, checkbox, segmented, empty, money, toast, errorText, plural } from '../ui.js';
import { DEFAULT_FILTERS, filterListings, sortListings, distanceMiles } from '../search.js';
import { PLACES } from '../data/places.js';
import { card } from './card.js';
import { listingMap } from './map.js';

const place = (id) => PLACES.find((p) => p.id === id);
const STATIONS = PLACES.filter((p) => p.id.startsWith('caltrain'));

export const CATEGORIES = [
  ['all', 'home', 'All homes', () => true],
  ['caltrain', 'train', 'Near Caltrain', (l) => Math.min(...STATIONS.map((s) => distanceMiles(s, l))) <= 0.8],
  ['bike', 'bike', 'Bike to Research Park', (l) => distanceMiles(place('research-park'), l) <= 2.5],
  ['entire', 'door', 'Entire homes', (l) => l.type === 'entire'],
  ['room', 'room', 'Private rooms', (l) => l.type === 'room'],
  ['furnished', 'sofa', 'Furnished', (l) => l.furnished],
  ['pets', 'paw', 'Pets welcome', (l) => l.cats || l.dogs !== 'none'],
  ['ev', 'bolt', 'EV charging', (l) => l.ev],
  ['short', 'short', 'Short leases', (l) => l.leaseMonths.some((m) => m < 12)],
  ['verified', 'shield', 'Verified only', (l) => l.verified],
];

// How many filters differ from the defaults (shown on the Filters button).
export function activeCount(f) {
  let n = 0;
  for (const [k, v] of Object.entries(DEFAULT_FILTERS)) {
    if (['q', 'availableBy', 'maxRent'].includes(k)) continue; // these live in the search pill
    if (k === 'near') { if (f.near?.place && f.near?.miles) n++; continue; }
    if (JSON.stringify(f[k]) !== JSON.stringify(v)) n++;
  }
  return n;
}

export async function render(root, ctx) {
  const all = await ctx.api.search();
  const apply = (f = ctx.filters, cat = ctx.category) => {
    const pred = CATEGORIES.find((c) => c[0] === cat)?.[3] || (() => true);
    return filterListings(all, f).filter(pred);
  };
  const sorted = (xs) => (ctx.sort === 'recommended'
    ? [...xs].sort((a, b) => (b.verified - a.verified) || (b.rating || 0) - (a.rating || 0) || b.postedAt.localeCompare(a.postedAt))
    : sortListings(xs, ctx.sort, ctx.filters.near?.place || 'downtown-pa'));

  // ---- categories bar
  const nActive = activeCount(ctx.filters);
  const cats = h('div', { class: 'cats' }, h('div', { class: 'cats-in' },
    h('div', { class: 'cat-row', role: 'toolbar', 'aria-label': 'Categories' }, ...CATEGORIES.map(([id, ic, label]) =>
      h('button', { class: 'cat', type: 'button', 'aria-pressed': String(ctx.category === id), onclick: () => { ctx.category = id; ctx.rerender(); } }, icon(ic), label))),
    h('button', { class: 'filters-btn', type: 'button', 'aria-label': 'Filters', onclick: () => filtersSheet(ctx, all, apply) }, icon('sliders', 'sm'), h('span', { class: 'lbl' }, 'Filters'), nActive ? h('span', { class: 'count' }, nActive) : null)));

  new ResizeObserver(() => document.documentElement.style.setProperty('--cats-h', `${cats.offsetHeight}px`)).observe(cats);
  // ---- results
  const results = sorted(apply());
  const listEl = h('div', { class: 'grid' });
  let mapApi = null;
  const onHover = (id) => mapApi?.highlight(id);
  for (const l of results) listEl.append(card(ctx, l, { onHover }));

  const nearName = place(ctx.filters.near?.place)?.name;
  const sortSel = h('select', { 'aria-label': 'Sort', onchange: (e) => { ctx.sort = e.target.value; ctx.rerender(); } },
    ...[['recommended', 'Sort: Recommended'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low'], ['newest', 'Newest'], ['distance', `Closest to ${nearName || 'downtown Palo Alto'}`]]
      .map(([v, t]) => h('option', { value: v, selected: ctx.sort === v }, t)));
  const isFiltered = nActive > 0 || ctx.filters.q || ctx.filters.maxRent || ctx.filters.availableBy || ctx.filters.near?.place;
  const head = h('div', { class: 'results-head' },
    h('h1', {}, results.length === all.length ? `${plural(all.length, 'home')} around Palo Alto` : `${plural(results.length, 'home')} of ${all.length}`),
    h('div', { class: 'row' },
      isFiltered ? h('button', { class: 'btn quiet small', type: 'button', onclick: () => saveSearchSheet(ctx) }, 'Save this search') : null,
      sortSel));

  const body = results.length ? listEl : empty('search', 'No exact matches', 'Try removing a filter, widening your budget or choosing another category.',
    h('button', { class: 'btn plain', onclick: () => { ctx.setFilters(structuredClone(DEFAULT_FILTERS)); ctx.category = 'all'; ctx.rerender(); } }, 'Clear all filters'));

  const mapEl = h('div', { class: 'map', role: 'region', 'aria-label': 'Map of homes' });
  const wrap = h('div', { class: 'explore' }, h('section', { class: 'results' }, head, body), h('div', { class: 'mapcol' }, mapEl));
  const fab = h('button', { class: 'map-fab', type: 'button', onclick: () => {
    const on = wrap.classList.toggle('show-map');
    fab.replaceChildren(icon(on ? 'list' : 'map', 'sm'), on ? 'Show list' : 'Show map');
    mapApi?.map?.invalidateSize();
  } }, icon('map', 'sm'), 'Show map');
  root.append(cats, wrap, fab);

  requestAnimationFrame(() => {
    mapApi = listingMap(mapEl, ctx, results, {
      onSelect: (id) => {
        const el = listEl.querySelector(`[data-id="${CSS.escape(id)}"]`);
        listEl.querySelectorAll('.card.hot').forEach((c) => c.classList.remove('hot'));
        el?.classList.add('hot');
        if (!wrap.classList.contains('show-map')) el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      },
    });
  });
}

function filtersSheet(ctx, all, apply) {
  let f = structuredClone(ctx.filters);
  const footCount = h('button', { class: 'btn dark', type: 'button' });
  const update = () => { footCount.textContent = `Show ${plural(apply(f).length, 'home')}`; drawHisto(); };
  const set = (k, v) => { f[k] = v; update(); };
  const num = (k, attrs = {}) => h('input', { type: 'number', inputmode: 'numeric', min: 0, value: f[k], oninput: (e) => set(k, e.target.value), ...attrs });

  // price range + histogram of all rents
  const rents = all.map((l) => l.rent);
  const lo = Math.floor(Math.min(...rents) / 250) * 250, hi = Math.ceil(Math.max(...rents) / 250) * 250, buckets = 24, step = (hi - lo) / buckets;
  const counts = Array.from({ length: buckets }, (_, i) => rents.filter((r) => r >= lo + i * step && (r < lo + (i + 1) * step || (i === buckets - 1 && r === hi))).length);
  const max = Math.max(1, ...counts);
  const histo = h('div', { class: 'histo', 'aria-hidden': 'true' });
  function drawHisto() {
    histo.replaceChildren(...counts.map((c, i) => {
      const a = lo + i * step, b = a + step;
      const inside = (!f.minRent || b > Number(f.minRent)) && (!f.maxRent || a <= Number(f.maxRent));
      return h('i', { class: inside ? 'in' : '', style: `height:${Math.max(4, (c / max) * 100)}%` });
    }));
  }

  const minRent = num('minRent', { placeholder: money(lo), 'aria-label': 'Minimum rent' });
  const maxRent = num('maxRent', { placeholder: `${money(hi)}+`, 'aria-label': 'Maximum rent' });
  const beds = segmented([['', 'Any'], ['1', '1+'], ['2', '2+'], ['3', '3+']], String(f.minBeds ?? ''), (v) => set('minBeds', v), 'Bedrooms');
  const baths = segmented([['', 'Any'], ['1', '1+'], ['1.5', '1.5+'], ['2', '2+']], String(f.minBaths ?? ''), (v) => set('minBaths', v), 'Bathrooms');
  const type = segmented([['any', 'Any type'], ['entire', 'Entire home'], ['room', 'Private room']], f.type, (v) => set('type', v), 'Type');
  const lease = segmented([['', 'Any'], ['3', '3 months'], ['6', '6 months'], ['12', '12 months'], ['24', '24 months']], String(f.leaseMonths || ''), (v) => set('leaseMonths', v), 'Lease length');
  const dogs = segmented([['', 'No dog'], ['small', 'Small dog'], ['any', 'Any size']], f.dogs || '', (v) => set('dogs', v), 'Dogs');
  const box = (k, label) => checkbox(label, { checked: f[k], onchange: (e) => set(k, e.target.checked) });
  const placeSel = h('select', { onchange: (e) => { f.near = { ...f.near, place: e.target.value }; update(); } },
    h('option', { value: '' }, 'No commute filter'), ...PLACES.map((p) => h('option', { value: p.id, selected: f.near?.place === p.id }, p.name)));
  const miles = h('select', { onchange: (e) => { f.near = { ...f.near, miles: e.target.value }; update(); } },
    ...[['', 'Any distance'], ['1', 'Within 1 mile'], ['2', 'Within 2 miles'], ['3', 'Within 3 miles'], ['5', 'Within 5 miles']].map(([v, t]) => h('option', { value: v, selected: String(f.near?.miles || '') === v }, t)));

  const more = h('div', { hidden: true },
    h('section', {}, h('h3', {}, 'Accessibility'), box('stepFree', 'Step-free entrance')),
    h('section', {}, h('h3', {}, 'Upfront costs'), h('p', { class: 'muted dense' }, 'California caps deposits at one month’s rent for most landlords.'),
      h('div', { class: 'cols-2' }, field('Max deposit', num('maxDeposit', { placeholder: 'Any' })), field('Max application fee', num('maxAppFee', { placeholder: 'Any' })))),
    h('section', {}, h('h3', {}, 'Landlord'), box('verifiedOnly', 'Verified landlords only'),
      field('Landlord rating', h('select', { onchange: (e) => set('minRating', e.target.value) }, ...[['', 'Any rating'], ['4', '4.0 and up'], ['4.5', '4.5 and up']].map(([v, t]) => h('option', { value: v, selected: String(f.minRating || '') === v }, t))))));
  const moreBtn = h('button', { class: 'link', type: 'button', onclick: () => { more.hidden = !more.hidden; moreBtn.textContent = more.hidden ? 'Show more' : 'Show less'; } }, 'Show more');

  const body = h('div', {},
    h('section', {}, h('h3', {}, 'Price range'), h('p', { class: 'muted dense' }, 'Monthly rent'), histo, h('div', { class: 'cols-2', style: 'margin-top:8px' }, field('Minimum', minRent), field('Maximum', maxRent))),
    h('section', {}, h('h3', {}, 'Type of place'), h('div', { style: 'margin-top:12px' }, type)),
    h('section', {}, h('h3', {}, 'Rooms'), h('p', { class: 'dense', style: 'margin:16px 0 8px' }, 'Bedrooms'), beds, h('p', { class: 'dense', style: 'margin:20px 0 8px' }, 'Bathrooms'), baths),
    h('section', {}, h('h3', {}, 'Move-in and lease'), field('Available by', h('input', { type: 'date', value: f.availableBy, oninput: (e) => set('availableBy', e.target.value) })), h('p', { class: 'dense', style: 'margin:20px 0 8px' }, 'Lease length offered'), lease),
    h('section', {}, h('h3', {}, 'Commute'), h('div', { class: 'cols-2' }, field('Place', placeSel), field('Distance', miles))),
    h('section', {}, h('h3', {}, 'Pets'), box('cats', 'Cats allowed'), h('div', { style: 'margin-top:8px' }, dogs)),
    h('section', {}, h('h3', {}, 'Amenities'),
      h('div', { class: 'cols-2' }, checkbox('In-unit laundry', { checked: f.laundry === 'unit', onchange: (e) => set('laundry', e.target.checked ? 'unit' : 'any') }),
        box('parking', 'Parking'), box('ev', 'EV charging'), box('ac', 'Air conditioning'), box('dishwasher', 'Dishwasher'), box('utilitiesIncluded', 'Utilities included'), box('furnished', 'Furnished'))),
    more, h('div', { style: 'padding-top:16px' }, moreBtn));

  const s = sheet({
    title: 'Filters', body, wide: false,
    foot: [h('button', { class: 'link', type: 'button', onclick: () => { s.close(); ctx.setFilters({ ...structuredClone(DEFAULT_FILTERS), q: ctx.filters.q, availableBy: '', maxRent: '' }); ctx.rerender(); } }, 'Clear all'), footCount],
  });
  footCount.onclick = () => { s.close(); ctx.setFilters(f); ctx.rerender(); };
  update();
}

function saveSearchSheet(ctx) {
  if (!ctx.requireSignIn('Sign in to save searches.')) return;
  const name = h('input', { maxlength: 60, autofocus: true, value: ctx.filters.maxRent ? `Under ${money(ctx.filters.maxRent)}` : 'My search' });
  const err = h('p', { class: 'err', role: 'alert' });
  const s = sheet({
    title: 'Save this search', body: h('form', { id: 'svs', onsubmit: async (e) => {
      e.preventDefault();
      try { await ctx.api.saveSearch(name.value, { ...ctx.filters, category: ctx.category }); s.close(); toast('Search saved. Find it under Saved.'); } catch (ex) { err.textContent = errorText(ex); }
    } }, field('Name', name, 'Saved searches keep your filters so you can run them again.'), err),
    foot: [h('span'), h('button', { class: 'btn', form: 'svs' }, 'Save search')],
  });
}
