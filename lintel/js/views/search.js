import { h, money, badge, facade, bedsText, dateText, check } from '../ui.js';
import { filterListings, sortListings, distanceMiles, commuteMinutes, DEFAULT_FILTERS } from '../search.js';
import { PLACES } from '../data/places.js';

let filters = structuredClone(DEFAULT_FILTERS);
let sortBy = 'newest';
let mode = 'list';

export function render(root, ctx) {
  const results = h('div');
  const countEl = h('span', { class: 'count num', 'aria-live': 'polite' });

  const update = () => {
    const place = PLACES.find((p) => p.id === filters.near.place) || null;
    const list = sortListings(filterListings(ctx.allListings(), filters), sortBy, place?.id);
    countEl.textContent = `${list.length} ${list.length === 1 ? 'place' : 'places'}`;
    results.replaceChildren(mode === 'map' ? mapView(list, ctx) : listView(list, place, reset));
  };
  const reset = () => { filters = structuredClone(DEFAULT_FILTERS); panel.replaceWith(panel = filterPanel(update, reset)); update(); };
  let panel = filterPanel(update, reset);

  const sortSel = h('select', { 'aria-label': 'Sort', onchange: (e) => { sortBy = e.target.value; update(); } },
    ...[['newest', 'Newest'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low'], ['distance', 'Distance to chosen place']].map(([v, t]) => h('option', { value: v, selected: v === sortBy }, t)));
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'View' },
    ...['list', 'map'].map((m) => h('button', { type: 'button', 'aria-pressed': String(mode === m), onclick: (e) => { mode = m; seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); update(); } }, m === 'list' ? 'List' : 'Map')));
  const toggle = h('button', { class: 'btn ghost filters-toggle', type: 'button', onclick: () => panel.classList.toggle('open') }, 'Filters');

  root.append(h('h1', {}, 'Places for rent around Palo Alto'),
    h('div', { class: 'search' }, panel, h('div', {}, h('div', { class: 'toolbar' }, countEl, toggle, sortSel, seg), results)));
  update();
}

function filterPanel(update, reset) {
  const num = (key, label, attrs = {}) => h('label', {}, label, h('input', { type: 'number', inputmode: 'numeric', min: 0, value: filters[key], ...attrs, oninput: (e) => { filters[key] = e.target.value; update(); } }));
  const sel = (key, label, opts) => h('label', {}, label, h('select', { onchange: (e) => { filters[key] = e.target.value; update(); } }, ...opts.map(([v, t]) => h('option', { value: v, selected: String(filters[key]) === String(v) }, t))));
  const box = (key, label) => check(label, { checked: filters[key], onchange: (e) => { filters[key] = e.target.checked; update(); } });

  return h('aside', { class: 'filters panel', 'aria-label': 'Filters' },
    h('fieldset', {}, h('legend', {}, 'Search'),
      h('input', { type: 'search', placeholder: 'Street, city or keyword', 'aria-label': 'Search by street, city or keyword', value: filters.q, oninput: (e) => { filters.q = e.target.value; update(); } }),
      h('div', { style: 'margin-top:10px' }, box('verifiedOnly', 'Verified landlords only'))),
    h('fieldset', {}, h('legend', {}, 'Rent per month'), h('div', { class: 'row' }, num('minRent', 'Min', { step: 100 }), num('maxRent', 'Max', { step: 100 }))),
    h('fieldset', {}, h('legend', {}, 'Space'),
      sel('type', 'Type', [['any', 'Any'], ['entire', 'Entire place'], ['room', 'Private room']]),
      h('div', { class: 'row', style: 'margin-top:8px' },
        sel('minBeds', 'Beds', [['', 'Any'], [0, 'Studio+'], [1, '1+'], [2, '2+'], [3, '3+']]),
        sel('minBaths', 'Baths', [['', 'Any'], [1, '1+'], [1.5, '1.5+'], [2, '2+']])),
      h('div', { style: 'margin-top:8px' }, num('minSqft', 'Min size (sq ft)', { step: 50 }))),
    h('fieldset', {}, h('legend', {}, 'Commute'),
      h('label', {}, 'Near', h('select', { onchange: (e) => { filters.near.place = e.target.value; update(); } },
        ...[['', 'Anywhere'], ...PLACES.map((p) => [p.id, p.name])].map(([v, t]) => h('option', { value: v, selected: filters.near.place === v }, t)))),
      h('label', { style: 'margin-top:8px' }, 'Within (miles)', h('input', { type: 'number', min: 0.5, step: 0.5, value: filters.near.miles, oninput: (e) => { filters.near.miles = e.target.value; update(); } })),
      h('div', { class: 'hint' }, 'Pick a place to see bike and transit estimates on each home.')),
    h('fieldset', {}, h('legend', {}, 'Move-in and lease'),
      h('label', {}, 'Available by', h('input', { type: 'date', value: filters.availableBy, onchange: (e) => { filters.availableBy = e.target.value; update(); } })),
      h('div', { style: 'margin-top:8px' }, sel('leaseMonths', 'Lease length', [['', 'Any'], [3, '3 months'], [6, '6 months'], [12, '12 months'], [24, '24 months']]))),
    h('fieldset', {}, h('legend', {}, 'Pets'),
      box('cats', 'Cats OK'),
      h('div', { style: 'margin-top:8px' }, sel('dogs', 'Dogs', [['', 'No dog'], ['small', 'Small dog'], ['any', 'Any size dog']])),
      h('div', { class: 'hint' }, 'Assistance animals are not pets and are allowed everywhere.')),
    h('fieldset', {}, h('legend', {}, 'Home features'),
      sel('laundry', 'Laundry', [['any', 'Any'], ['unit', 'In unit']]),
      h('div', { class: 'checks', style: 'margin-top:10px' },
        box('parking', 'Parking'), box('ev', 'EV charging'), box('ac', 'Air conditioning'), box('dishwasher', 'Dishwasher'),
        box('utilitiesIncluded', 'Utilities included'), box('furnished', 'Furnished'), box('stepFree', 'Step-free or elevator'))),
    h('fieldset', {}, h('legend', {}, 'Upfront costs'),
      h('div', { class: 'row' }, num('maxDeposit', 'Max deposit', { step: 100 }), num('maxAppFee', 'Max screening fee'))),
    h('fieldset', {}, h('legend', {}, 'Landlord'),
      sel('minRating', 'Minimum rating', [['', 'Any'], [4, '4.0+'], [4.5, '4.5+']])),
    h('fieldset', {}, h('button', { class: 'btn quiet', type: 'button', onclick: reset }, 'Clear all filters')),
  );
}

function listView(list, place, reset) {
  if (!list.length) return h('div', { class: 'panel empty' }, h('h2', {}, 'No places match all of these filters'), h('p', { class: 'muted', style: 'margin-inline:auto' }, 'Try a higher rent limit, a wider distance, or fewer must-haves.'), h('button', { class: 'btn', onclick: reset }, 'Clear all filters'));
  return h('div', { class: 'results' }, ...list.map((l) => card(l, place)));
}

function card(l, place) {
  const commute = place ? (() => { const d = distanceMiles(place, l); const c = commuteMinutes(d); return `${d.toFixed(1)} mi to ${place.name} · ${c.bike} min bike · ${c.transit} min transit`; })() : null;
  return h('a', { class: `card${l.verified ? '' : ' unverified'}`, href: `#/listing/${l.id}` },
    facade(l),
    h('div', { class: 'body' },
      h('div', { class: 'price num' }, money(l.rent), h('small', {}, ' /month')),
      h('div', { class: 'title' }, l.title),
      h('div', { class: 'meta' }, `${bedsText(l)} · ${l.baths} bath · ${l.sqft} sq ft · ${l.city}`),
      h('div', { class: 'meta' }, `Available ${dateText(l.availableFrom)}`),
      commute ? h('div', { class: 'meta' }, commute) : null,
      h('div', { class: 'tags' }, badge(l), l.rating ? h('span', { class: 'badge info' }, `Landlord ${l.rating.toFixed(1)}`) : null)));
}

function mapView(list, ctx) {
  const el = h('div', { id: 'map', role: 'region', 'aria-label': 'Map of results' });
  if (!window.L) {
    return h('div', { class: 'panel empty' }, h('p', {}, 'The map could not load. The list view has every result.'));
  }
  requestAnimationFrame(() => {
    const map = window.L.map(el).setView([37.43, -122.15], 13);
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    const pts = [];
    for (const l of list) {
      const icon = window.L.divIcon({ className: '', html: `<span class="badge ${l.verified ? 'ok' : 'warn'}" style="background:${l.verified ? '#fff' : '#fbf0dc'};border:1.5px solid ${l.verified ? '#2f7d5b' : '#a86a12'}">${money(l.rent)}</span>`, iconSize: null });
      window.L.marker([l.lat, l.lng], { icon, title: l.title }).addTo(map).on('click', () => ctx.go(`#/listing/${l.id}`));
      pts.push([l.lat, l.lng]);
    }
    if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
  });
  return el;
}
