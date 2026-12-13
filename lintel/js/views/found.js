import { h, field, toast } from '../ui.js';
import { buildFoundListing, FOUND_CITIES } from '../foundListing.js';

export function render(root, ctx) {
  const form = { url: '', title: '', rent: '', beds: '1', type: 'entire', city: 'Palo Alto', availableFrom: '' };
  const errs = h('div', { role: 'alert' });
  const inp = (key, attrs = {}) => h('input', { value: form[key], ...attrs, oninput: (e) => { form[key] = e.target.value; } });
  const sel = (key, opts) => { const s = h('select', { onchange: (e) => { form[key] = e.target.value; } }, ...opts.map(([v, t]) => h('option', { value: v }, t))); s.value = form[key]; return s; };

  const submit = (e) => {
    e.preventDefault();
    const { listing, errors } = buildFoundListing(form);
    errs.replaceChildren(...errors.map((m) => h('p', { class: 'err' }, m)));
    if (!listing) return;
    ctx.state.foundListings.push(listing);
    ctx.save();
    toast('Added as an unverified listing');
    ctx.go(`#/listing/${listing.id}`);
  };

  root.append(h('div', { style: 'max-width:720px' },
    h('h1', {}, 'Add a listing you found'),
    h('p', { class: 'muted' }, 'Saw a place on Facebook Marketplace, Craigslist or anywhere else? Paste the link and the basics to keep it next to your other options. It will show as Unverified, and you’ll contact the poster on the original site.'),
    h('div', { class: 'callout warn' }, h('p', {}, 'We don’t copy anything from the other site; only what you type here is saved, in your browser. Other people’s photos and descriptions belong to them.')),
    h('form', { class: 'panel', onsubmit: submit, novalidate: true },
      field('Link to the listing', inp('url', { type: 'url', placeholder: 'https://www.facebook.com/marketplace/item/…', required: true })),
      field('Short title', inp('title', { placeholder: '1BR near Cal Ave', maxlength: 80 })),
      h('div', { class: 'row' },
        field('Monthly rent', inp('rent', { type: 'number', min: 0, step: 50 })),
        field('Bedrooms', sel('beds', [['0', 'Studio'], ['1', '1'], ['2', '2'], ['3', '3+']])),
        field('Type', sel('type', [['entire', 'Entire place'], ['room', 'Private room']])),
        field('City', sel('city', FOUND_CITIES.map((c) => [c, c]))),
        field('Available from', inp('availableFrom', { type: 'date' }))),
      errs,
      h('button', { class: 'btn', type: 'submit' }, 'Add listing')),
  ));
}
