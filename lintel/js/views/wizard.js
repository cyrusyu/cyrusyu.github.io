// Create or edit a listing, one question at a time. Drafts save on every step.
import { h, icon, field, checkbox, toggle, stepper, segmented, toast, errorText, money, media, plural, bathsText } from '../ui.js';
import { LISTING_DEFAULTS } from '../api/shapes.js';
import { LANDLORD_CITIES, ATTESTATIONS } from '../landlord.js';
import { CITY_CENTERS } from '../foundListing.js';
import { checkListingText } from '../rules/fairHousing.js';
import { publishErrors, MAX_PHOTOS } from '../rules/listing.js';
import { APPLICATION_FEE_CAP, maxDeposit, DEFAULT_COMMISSION_RATE } from '../rules/money.js';
import { resizeImage } from '../api/photos.js';
import { verifyRows } from './host.js';

const STEPS = ['type', 'location', 'basics', 'amenities', 'photos', 'words', 'price', 'standards', 'commitments', 'review'];

export async function render(root, ctx, id) {
  let d;
  if (id) {
    d = await ctx.api.listing(id);
    if (!d || !d.mine) { ctx.go('#/host'); return; }
    if (d.status === 'rented') { toast('This home is rented. Create a new listing to rent it again.'); ctx.go('#/host'); return; }
  } else {
    d = { ...structuredClone(LISTING_DEFAULTS), availableFrom: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10) };
  }
  d.standards = { ...LISTING_DEFAULTS.standards, ...(d.standards || {}) };
  d.attest = { ...LISTING_DEFAULTS.attest, ...(d.attest || {}) };
  let step = id ? STEPS.length - 1 : 0;
  document.body.classList.add('wizard');

  const body = h('div', { class: 'wiz-body' });
  const progress = h('div', { class: 'wiz-progress', 'aria-hidden': 'true' });
  const back = h('button', { class: 'link', type: 'button' }, 'Back');
  const next = h('button', { class: 'btn dark', type: 'button' }, 'Next');
  const exit = h('button', { class: 'btn quiet small', type: 'button', style: 'position:absolute; right:var(--pad); top:16px' }, 'Save and exit');
  root.append(h('div', { class: 'wiz', style: 'position:relative' }, exit, body, h('div', { class: 'wiz-foot' }, progress, h('div', { class: 'wiz-actions' }, back, next))));

  async function save() {
    const newId = await ctx.api.saveDraft(d);
    if (!d.id) { d.id = newId; history.replaceState(null, '', `#/host/edit/${newId}`); await ctx.refresh(); }
    return d.id;
  }
  exit.onclick = async () => { try { await save(); toast(d.status === 'published' ? 'Changes saved' : 'Draft saved'); ctx.go('#/host'); } catch (e) { toast(errorText(e)); } };
  back.onclick = () => { if (step > 0) { step--; draw(); } };
  next.onclick = async () => {
    const problem = validate();
    if (problem) { toast(problem); return; }
    next.disabled = true;
    try {
      await save();
      if (step < STEPS.length - 1) { step++; draw(); }
      else if (d.status === 'published') { toast('Changes saved'); ctx.go('#/host'); }
      else { await ctx.api.publish(d.id); await ctx.refresh(); toast('Published. Renters can apply now.'); ctx.go('#/host'); }
    } catch (e) { toast(errorText(e)); }
    next.disabled = false;
  };

  function validate() {
    const s = STEPS[step];
    if (s === 'location' && !d.address.trim()) return 'Add the street address.';
    if (s === 'words' && !d.title.trim()) return 'Add a title.';
    if (s === 'price' && !(Number(d.rent) > 0)) return 'Enter the monthly rent.';
    return null;
  }

  const q = (title, sub) => [h('h1', {}, title), sub ? h('p', { class: 'muted' }, sub) : null];
  const tile = (on, label, ic, onClick, sub) => h('button', { class: `tile${sub ? ' big' : ''}`, type: 'button', 'aria-pressed': String(!!on), onclick: (e) => { onClick(); e.currentTarget.setAttribute('aria-pressed', String(!!onClick.state?.())); } }, icon(ic, 'lg'), h('span', {}, label, sub ? h('br') : null, sub ? h('small', {}, sub) : null));
  const flip = (k) => { const f = () => { d[k] = !d[k]; }; f.state = () => d[k]; return f; };

  const VIEWS = {
    type: () => {
      const pick = (t) => { d.type = t; draw(); };
      return [...q('What are you renting out?'),
        h('div', { class: 'tiles', style: 'grid-template-columns:1fr; margin-top:24px' },
          h('button', { class: 'tile big', type: 'button', 'aria-pressed': String(d.type === 'entire'), onclick: () => pick('entire') }, icon('home', 'lg'), h('span', {}, 'An entire home', h('br'), h('small', {}, 'A house, apartment, cottage or studio with its own entrance.'))),
          h('button', { class: 'tile big', type: 'button', 'aria-pressed': String(d.type === 'room'), onclick: () => pick('room') }, icon('room', 'lg'), h('span', {}, 'A private room', h('br'), h('small', {}, 'A bedroom in a shared home. Kitchen and other spaces are shared.'))))];
    },
    location: () => {
      const addr = h('input', { value: d.address, maxlength: 120, autocomplete: 'street-address', placeholder: '123 Example St', oninput: (e) => { d.address = e.target.value; } });
      const city = h('select', { onchange: (e) => { d.city = e.target.value; [d.lat, d.lng] = CITY_CENTERS[d.city]; marker?.setLatLng([d.lat, d.lng]); map?.setView([d.lat, d.lng], 14); } }, ...LANDLORD_CITIES.map((c) => h('option', { value: c, selected: d.city === c }, c)));
      if (d.lat == null) [d.lat, d.lng] = CITY_CENTERS[d.city] || CITY_CENTERS['Palo Alto'];
      const mapEl = h('div', { class: 'wiz-map map' });
      let map, marker;
      requestAnimationFrame(() => {
        if (!window.L) return;
        map = L.map(mapEl).setView([d.lat, d.lng], 15);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
        marker = L.marker([d.lat, d.lng], { draggable: true, icon: L.divIcon({ className: 'pin-wrap', html: '<div class="pin sel" style="padding:8px"><svg class="ico sm" viewBox="0 0 24 24"><path d="M4 10.5L12 4l8 6.5V20h-5v-6H9v6H4z"/></svg></div>', iconSize: null }) }).addTo(map);
        marker.on('dragend', () => { const p = marker.getLatLng(); d.lat = +p.lat.toFixed(6); d.lng = +p.lng.toFixed(6); });
        map.on('click', (e) => { marker.setLatLng(e.latlng); d.lat = +e.latlng.lat.toFixed(6); d.lng = +e.latlng.lng.toFixed(6); });
      });
      return [...q('Where is it?', 'The street address shows on your listing so renters can plan a commute.'),
        field('Street address', addr, 'Include the unit number if there is one.'), field('City', city),
        h('p', { class: 'dense', style: 'margin-top:24px' }, 'Drag the pin to the front door.'), mapEl];
    },
    basics: () => {
      const leases = [3, 6, 12, 24];
      return [...q('The basics', 'Add more details, like the size, later.'),
        h('div', { style: 'margin-top:16px' },
          stepper('Bedrooms', d.beds, { min: 0, max: 10, onChange: (v) => { d.beds = v; }, format: (v) => (v === 0 ? 'Studio' : v) }),
          stepper('Bathrooms', Number(d.baths), { min: 0.5, max: 10, step: 0.5, onChange: (v) => { d.baths = v; } })),
        h('div', { class: 'cols-2' },
          field('Size in square feet', h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 20000, value: d.sqft || '', oninput: (e) => { d.sqft = Number(e.target.value) || 0; } })),
          field('Available from', h('input', { type: 'date', value: d.availableFrom || '', oninput: (e) => { d.availableFrom = e.target.value; } }))),
        h('p', { class: 'dense', style: 'margin:24px 0 8px; font-weight:500' }, 'Lease lengths you offer'),
        h('div', { class: 'seg' }, ...leases.map((m) => h('button', { type: 'button', 'aria-pressed': String(d.leaseMonths.includes(m)), onclick: (e) => {
          const on = !d.leaseMonths.includes(m);
          const nextList = on ? [...d.leaseMonths, m].sort((a, b) => a - b) : d.leaseMonths.filter((x) => x !== m);
          if (!nextList.length) { toast('Offer at least one lease length.'); return; }
          d.leaseMonths = nextList; e.currentTarget.setAttribute('aria-pressed', String(on));
        } }, `${m} months`))),
        h('p', { class: 'small muted', style: 'margin-top:12px' }, 'Palo Alto requires most landlords to offer a lease of at least one year.')];
    },
    amenities: () => [...q('What does your place offer?', 'Renters filter by these, so check what’s true.'),
      h('p', { class: 'dense', style: 'margin:24px 0 8px; font-weight:500' }, 'Laundry'),
      segmented([['unit', 'In the unit'], ['shared', 'Shared'], ['none', 'None']], d.laundry, (v) => { d.laundry = v; }, 'Laundry'),
      h('div', { class: 'tiles', style: 'margin-top:24px' },
        tile(d.parking, 'Parking', 'car', flip('parking')), tile(d.ev, 'EV charger', 'bolt', flip('ev')), tile(d.ac, 'Air conditioning', 'snow', flip('ac')),
        tile(d.dishwasher, 'Dishwasher', 'dish', flip('dishwasher')), tile(d.utilitiesIncluded, 'Utilities included', 'drop', flip('utilitiesIncluded')),
        tile(d.furnished, 'Furnished', 'sofa', flip('furnished')), tile(d.stepFree, 'Step-free entrance', 'access', flip('stepFree')), tile(d.cats, 'Cats allowed', 'paw', flip('cats'))),
      h('p', { class: 'dense', style: 'margin:24px 0 8px; font-weight:500' }, 'Dogs'),
      segmented([['none', 'No dogs'], ['small', 'Small dogs'], ['any', 'Any size']], d.dogs, (v) => { d.dogs = v; }, 'Dogs'),
      h('p', { class: 'small muted', style: 'margin-top:12px' }, 'Assistance animals aren’t pets. You must allow them whatever you choose here.')],
    photos: () => {
      const grid = h('div', { class: 'photos' });
      const status = h('p', { class: 'small muted', role: 'status' });
      const drawPhotos = () => {
        grid.replaceChildren(...d.photos.map((ref, i) => h('div', { class: 'photo' }, media(ctx, d, ref, { alt: `Photo ${i + 1}` }),
          i === 0 ? h('span', { class: 'tag cover' }, 'Cover photo') : null,
          h('div', { class: 'acts' },
            i > 0 ? h('button', { type: 'button', 'aria-label': 'Make cover photo', title: 'Make cover photo', onclick: async () => { const order = [ref, ...d.photos.filter((x) => x !== ref)]; await ctx.api.setPhotoOrder(d.id, order); d.photos = order; drawPhotos(); } }, icon('up', 'sm')) : null,
            h('button', { type: 'button', 'aria-label': 'Remove photo', title: 'Remove photo', onclick: async () => { await ctx.api.removePhoto(d.id, ref); d.photos = d.photos.filter((x) => x !== ref); drawPhotos(); } }, icon('trash', 'sm'))))));
        status.textContent = `${d.photos.length} of ${MAX_PHOTOS} photos`;
      };
      const add = async (files) => {
        for (const f of [...files]) {
          if (d.photos.length >= MAX_PHOTOS) { toast('Use at most 10 photos.'); break; }
          try {
            status.textContent = `Adding ${f.name}…`;
            const blob = await resizeImage(f);
            const ref = await ctx.api.uploadPhoto(d.id, blob);
            d.photos = [...d.photos, ref];
            drawPhotos();
          } catch (e) { toast(errorText(e)); }
        }
        drawPhotos();
      };
      const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, class: 'sr', id: 'ph-in', onchange: (e) => add(e.target.files) });
      const drop = h('div', { class: 'drop' }, icon('camera', 'lg'), h('b', {}, 'Drag photos here'), h('span', { class: 'muted dense' }, 'JPEG, PNG or WebP. Up to 10. We resize them so they load fast.'),
        h('label', { class: 'btn plain small', for: 'ph-in', tabindex: 0, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } } }, 'Choose photos'), input);
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); });
      drawPhotos();
      return [...q('Add some photos', 'Daylight, every room, and the outside. The first one is the cover. Without photos, renters see a drawing made from your details.'), drop, status, grid];
    },
    words: () => {
      const findings = h('div', { 'aria-live': 'polite' });
      const tc = h('div', { class: 'counter' }), dc = h('div', { class: 'counter' });
      const check = () => {
        tc.textContent = `${d.title.length}/80`; dc.textContent = `${d.description.length}/3000`;
        const f = checkListingText(`${d.title}\n${d.description}`);
        findings.replaceChildren(...f.map((x) => h('div', { class: 'finding' }, h('b', {}, `“${x.phrase}”`), ` ${x.why}`)));
      };
      const t = h('input', { value: d.title, maxlength: 80, placeholder: 'Sunny 1BR near Cal Ave Caltrain', oninput: (e) => { d.title = e.target.value; check(); } });
      const ds = h('textarea', { maxlength: 3000, rows: 8, placeholder: 'What’s it like to live there? Light, quiet, the commute, what’s nearby.', oninput: (e) => { d.description = e.target.value; check(); } }, d.description);
      check();
      return [...q('Describe your place', 'Write about the home, not the tenant you imagine. Phrases like “perfect for a single professional” or “no Section 8” are illegal in California, and Lintel flags them as you type.'),
        field('Title', t), tc, field('Description', ds), dc, findings];
    },
    price: () => {
      const out = h('div', { 'aria-live': 'polite' });
      const recheck = () => {
        const rent = Number(d.rent) || 0, dep = Number(d.deposit) || 0, fee = Number(d.appFee) || 0;
        const msgs = [];
        if (dep > maxDeposit(rent, d.attest.smallLandlord)) msgs.push(`The deposit can be at most ${money(maxDeposit(rent, d.attest.smallLandlord))}: ${d.attest.smallLandlord ? 'two months’ rent for small landlords' : 'one month’s rent'} (California AB 12).`);
        if (fee > APPLICATION_FEE_CAP) msgs.push(`Screening fees are capped at ${money(APPLICATION_FEE_CAP)} in California this year.`);
        out.replaceChildren(...msgs.map((m) => h('div', { class: 'finding' }, m)),
          rent ? h('div', { class: 'note', style: 'margin-top:16px' }, h('p', {}, h('strong', {}, `Lintel’s fee: ${money(Math.round(rent * DEFAULT_COMMISSION_RATE * 100) / 100)}. `), `${Math.round(DEFAULT_COMMISSION_RATE * 100)}% of the first month, billed to you only when a lease is signed. Renters pay nothing.`)) : null);
      };
      const num = (k, attrs) => h('input', { type: 'number', inputmode: 'decimal', min: 0, value: d[k] || '', oninput: (e) => { d[k] = Number(e.target.value) || 0; recheck(); }, ...attrs });
      recheck();
      return [...q('Set your price', 'Renters see everything due at move-in before they apply.'),
        field('Monthly rent', num('rent', { step: 25, placeholder: '3000' })),
        h('div', { class: 'cols-2' }, field('Security deposit', num('deposit', { step: 25 })), field('Application fee', num('appFee', { step: 1 }), 'Optional. Most Lintel landlords charge none, since renters share one report.')),
        h('div', { class: 'item', style: 'padding:16px 0; border-top:0' }, h('div', { class: 'grow' }, h('div', {}, 'I’m a small landlord'), h('div', { class: 'muted dense' }, 'A person or family LLC owning no more than two properties with four units in total. You may then ask up to two months’ rent as deposit.')),
          toggle({ checked: d.attest.smallLandlord, onchange: (e) => { d.attest.smallLandlord = e.target.checked; recheck(); } })),
        out];
    },
    standards: () => [...q('Who qualifies', 'Set these before anyone applies. Lintel measures every applicant against them, in the order they apply, and these are the only reasons you can give for saying no.'),
      h('p', { class: 'dense', style: 'margin:24px 0 8px; font-weight:500' }, 'Monthly income, as a multiple of rent'),
      segmented([[1.5, '1.5×'], [2, '2×'], [2.5, '2.5×'], [3, '3×']], Number(d.standards.incomeMultiple), (v) => { d.standards.incomeMultiple = v; }, 'Income multiple'),
      h('p', { class: 'small muted', style: 'margin-top:8px' }, 'Lintel caps this at 3×. With a voucher, it’s measured against the renter’s share of rent.'),
      field('Minimum credit score', h('input', { type: 'number', inputmode: 'numeric', min: 300, max: 850, step: 10, value: d.standards.minCredit, oninput: (e) => { d.standards.minCredit = Number(e.target.value); } }), 'Between 300 and 850. Renters with a subsidy can show other proof of payment instead.'),
      h('div', { style: 'margin-top:8px' }, stepper('Most people who can live here', d.standards.maxOccupants, { min: 1, max: 12, onChange: (v) => { d.standards.maxOccupants = v; }, sub: 'A common guide is two per bedroom, plus one.' })),
      h('div', { class: 'item', style: 'padding:16px 0; border-top:0' }, h('div', { class: 'grow' }, 'Smoking allowed'), toggle({ checked: d.standards.smokingAllowed, onchange: (e) => { d.standards.smokingAllowed = e.target.checked; } }))],
    commitments: () => [...q('Your commitments', 'Every Lintel landlord agrees to these. They’re the law in California, and they keep the marketplace fair.'),
      h('div', { style: 'margin-top:16px' }, ...Object.entries(ATTESTATIONS).map(([k, text]) => checkbox(text, { checked: d.attest[k], onchange: (e) => { d.attest[k] = e.target.checked; } })))],
    review: async () => {
      const me = await ctx.api.myProfile();
      const errs = publishErrors(d, { ownerVerified: d.sample || me.ownerVerified });
      const verifyBlock = !d.sample && !me.ownerVerified ? h('div', {}, h('div', { class: 'group-title' }, h('h2', {}, 'Verify to publish')), await verifyRows(ctx, () => draw())) : null;
      const go = (s) => h('button', { class: 'link', type: 'button', onclick: () => { step = STEPS.indexOf(s); draw(); } }, 'Edit');
      const row = (title, value, s) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', {}, title), h('div', { class: 'muted' }, value)), go(s));
      next.textContent = d.status === 'published' ? 'Save changes' : 'Publish';
      next.disabled = d.status !== 'published' && errs.length > 0;
      return [...q(d.status === 'published' ? 'Review your listing' : 'Review and publish', d.status === 'published' ? 'Your listing is live. Changes are checked again when you save.' : 'Here’s what renters will see.'),
        errs.length && d.status !== 'published' ? h('div', { class: 'note red', style: 'margin-top:24px' }, h('p', {}, h('strong', {}, 'Before you can publish')), h('ul', {}, ...errs.map((e) => h('li', {}, e)))) : null,
        verifyBlock,
        h('div', { class: 'group-title' }, h('h2', {}, 'Your listing')),
        h('div', { class: 'group' },
          row('Type', d.type === 'room' ? 'Private room' : 'Entire home', 'type'),
          row('Location', d.address ? `${d.address}, ${d.city}` : 'No address yet', 'location'),
          row('Basics', `${d.beds === 0 ? 'Studio' : plural(d.beds, 'bedroom')}, ${bathsText(d.baths)}${d.sqft ? `, ${d.sqft} sq ft` : ''}. Leases of ${d.leaseMonths.join(', ')} months`, 'basics'),
          row('Photos', d.photos.length ? plural(d.photos.length, 'photo') : 'None. Renters see a drawing.', 'photos'),
          row('Title', d.title || 'No title yet', 'words'),
          row('Price', d.rent ? `${money(d.rent)} a month, ${d.deposit ? `${money(d.deposit)} deposit` : 'no deposit'}, ${d.appFee ? money(d.appFee) : 'no'} application fee` : 'No rent yet', 'price'),
          row('Who qualifies', `${d.standards.incomeMultiple}× rent, ${d.standards.minCredit}+ credit, up to ${d.standards.maxOccupants} people`, 'standards'),
          row('Commitments', Object.keys(ATTESTATIONS).every((k) => d.attest[k]) ? 'All confirmed' : 'Not all confirmed', 'commitments')),
        ];
    },
  };

  async function draw() {
    next.textContent = 'Next';
    next.disabled = false;
    back.style.visibility = step === 0 ? 'hidden' : 'visible';
    progress.replaceChildren(...STEPS.map((_, i) => h('i', { class: i <= step ? 'done' : '' })));
    const content = await VIEWS[STEPS[step]]();
    body.replaceChildren(...content.flat().filter(Boolean));
    window.scrollTo(0, 0);
    body.querySelector('input, textarea, select')?.focus({ preventScroll: true });
  }
  await draw();
}
