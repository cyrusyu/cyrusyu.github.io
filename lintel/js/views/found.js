// Add a listing you found elsewhere. Lintel never fetches or copies the other site: you paste the
// link and type the basics, and it shows as Unverified with a link back.
import { h, icon, field, toast, errorText, money } from '../ui.js';
import { FOUND_CITIES } from '../foundListing.js';

export async function render(root, ctx) {
  const page = h('div', { class: 'page narrow' });
  root.append(page);
  const all = await ctx.api.search();
  const mine = all.filter((l) => !l.verified && l.addedByMe);
  const f = { url: '', title: '', rent: '', beds: '1', type: 'entire', city: 'Palo Alto', availableFrom: '' };
  const inp = (k, attrs = {}) => h('input', { value: f[k], oninput: (e) => { f[k] = e.target.value; }, ...attrs });
  const sel = (k, opts) => h('select', { onchange: (e) => { f[k] = e.target.value; } }, ...opts.map(([v, t]) => h('option', { value: v, selected: f[k] === v }, t)));
  const err = h('div', { role: 'alert' });

  page.append(h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Add a listing you found'),
    h('p', { class: 'muted' }, 'Seen a place on Craigslist or Facebook Marketplace? Add it so you can compare it with verified homes on the map.'))),
  h('div', { class: 'note warn' }, h('p', {}, h('strong', {}, 'It will show as Unverified. '), 'Lintel can’t confirm that the home or the poster is real. Others see your title and price here, and contact the poster through your link. Never send money before you’ve seen the place.')),
  h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!ctx.requireSignIn('Sign in to add listings you found.')) return;
    err.replaceChildren();
    try { const id = await ctx.api.addFound(f); toast('Added as unverified'); ctx.go(`#/listing/${id}`); }
    catch (ex) { err.replaceChildren(...(ex.errors || [ex.message]).map((m) => h('p', { class: 'err' }, m))); }
  } },
  field('Link to the listing', inp('url', { type: 'url', inputmode: 'url', placeholder: 'https://', required: true, maxlength: 500 }), 'The full address of the post, starting with https://'),
  field('Short title', inp('title', { maxlength: 80, placeholder: '1BR near Cal Ave', required: true })),
  h('div', { class: 'cols-2' },
    field('Monthly rent', inp('rent', { type: 'number', inputmode: 'numeric', min: 1, required: true })),
    field('City', sel('city', FOUND_CITIES.map((c) => [c, c])))),
  h('div', { class: 'cols-2' },
    field('Type', sel('type', [['entire', 'Entire home'], ['room', 'Private room']])),
    field('Bedrooms', sel('beds', [['0', 'Studio'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4+']]))),
  field('Available from', inp('availableFrom', { type: 'date' })),
  err, h('button', { class: 'btn', style: 'margin-top:24px' }, 'Add listing')));

  if (mine.length) {
    page.append(h('div', { class: 'group-title' }, h('h2', {}, 'Links you added')));
    const g = h('div', { class: 'group' });
    for (const l of mine) g.append(h('div', { class: 'item' }, icon('link'),
      h('a', { class: 'grow', href: `#/listing/${l.id}`, style: 'text-decoration:none' }, h('div', {}, l.title), h('div', { class: 'muted' }, `${money(l.rent)} a month in ${l.city}`)),
      h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Remove ${l.title}`, onclick: async () => { try { await ctx.api.removeFound(l.id); toast('Removed'); ctx.rerender(); } catch (e) { toast(errorText(e)); } } }, icon('trash', 'sm'))));
    page.append(g);
  }
}
