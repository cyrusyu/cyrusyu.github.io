// Saved homes and saved searches.
import { h, icon, empty, toast, errorText, money, plural, shortDate } from '../ui.js';
import { DEFAULT_FILTERS } from '../search.js';
import { PLACES } from '../data/places.js';
import { card } from './card.js';

function describe(f) {
  const bits = [];
  if (f.q) bits.push(f.q);
  if (f.near?.place) bits.push(`near ${PLACES.find((p) => p.id === f.near.place)?.name || 'a place'}`);
  if (f.maxRent) bits.push(`up to ${money(f.maxRent)}`);
  if (f.minBeds) bits.push(`${f.minBeds}+ bedrooms`);
  if (f.type && f.type !== 'any') bits.push(f.type === 'room' ? 'private rooms' : 'entire homes');
  if (f.cats || f.dogs) bits.push('pets');
  if (f.verifiedOnly) bits.push('verified only');
  return bits.join(', ') || 'All homes';
}

export async function render(root, ctx) {
  const [ids, all, searches] = await Promise.all([ctx.api.saved(), ctx.api.search(), ctx.api.savedSearches()]);
  const byId = new Map(all.map((l) => [l.id, l]));
  const homes = ids.map((id) => byId.get(id)).filter(Boolean);
  const page = h('div', { class: 'page' });
  root.append(page);
  page.append(h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Saved'), h('p', { class: 'muted' }, 'Homes you’ve hearted and searches you’ve kept.'))));

  if (searches.length) {
    page.append(h('div', { class: 'group-title', style: 'margin-top:0' }, h('h2', {}, 'Searches')));
    const g = h('div', { class: 'group', style: 'max-width:760px; margin-bottom:40px' });
    for (const s of searches) {
      const run = () => { const { category, ...f } = s.filters; ctx.setFilters({ ...structuredClone(DEFAULT_FILTERS), ...f }); ctx.category = category || 'all'; ctx.go('#/'); };
      g.append(h('div', { class: 'item' }, icon('search'),
        h('div', { class: 'grow' }, h('div', {}, s.name), h('div', { class: 'muted' }, `${describe(s.filters)}. Saved ${shortDate(s.createdAt)}.`)),
        h('button', { class: 'btn quiet small', type: 'button', onclick: run }, 'Show homes'),
        h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Delete ${s.name}`, onclick: async () => { try { await ctx.api.deleteSearch(s.id); toast('Search deleted'); ctx.rerender(); } catch (e) { toast(errorText(e)); } } }, icon('trash', 'sm'))));
    }
    page.append(g);
  }

  page.append(h('div', { class: 'group-title', style: searches.length ? '' : 'margin-top:0' }, h('h2', {}, homes.length ? plural(homes.length, 'saved home') : 'Homes')));
  if (!homes.length) page.append(empty('heart', 'Nothing saved yet', 'Tap the heart on any home to keep it here.', h('a', { class: 'btn', href: '#/' }, 'Explore homes')));
  else page.append(h('div', { class: 'grid' }, ...homes.map((l) => card(ctx, l))));
}
