// A home: gallery, details, what the landlord checks, and the sticky apply card.
import { h, icon, media, facade, money, dateText, shortDate, bedsText, bathsText, availableText, avatar, stars, sheet, field, toast, errorText, empty, plural } from '../ui.js';
import { meetsStandards } from '../rules/screening.js';
import { distanceMiles, commuteMinutes } from '../search.js';
import { PLACES } from '../data/places.js';
import { OPTIONAL_LABELS, sharedRows } from './labels.js';
import { listingMap } from './map.js';

const STATIONS = PLACES.filter((p) => p.id.startsWith('caltrain'));
const OPEN = ['submitted', 'conditional', 'cleared', 'review', 'approved', 'leased'];

export const AMENITIES = [
  ['laundry', 'washer', (l) => (l.laundry === 'unit' ? 'Washer and dryer in unit' : l.laundry === 'shared' ? 'Shared laundry' : null), 'Laundry'],
  ['parking', 'car', (l) => (l.parking ? 'Parking' : null), 'Parking'],
  ['ev', 'bolt', (l) => (l.ev ? 'EV charger' : null), 'EV charger'],
  ['ac', 'snow', (l) => (l.ac ? 'Air conditioning' : null), 'Air conditioning'],
  ['dishwasher', 'dish', (l) => (l.dishwasher ? 'Dishwasher' : null), 'Dishwasher'],
  ['utilities', 'drop', (l) => (l.utilitiesIncluded ? 'Utilities included' : null), 'Utilities included'],
  ['furnished', 'sofa', (l) => (l.furnished ? 'Furnished' : null), 'Furnished'],
  ['stepFree', 'access', (l) => (l.stepFree ? 'Step-free entrance' : null), 'Step-free entrance'],
  ['cats', 'paw', (l) => (l.cats ? 'Cats allowed' : null), 'Cats allowed'],
  ['dogs', 'paw', (l) => (l.dogs === 'any' ? 'Dogs of any size allowed' : l.dogs === 'small' ? 'Small dogs allowed' : null), 'Dogs allowed'],
];

export function renterPreview(renter, verif) {
  return {
    monthlyIncome: verif.income?.detail?.monthlyIncome ?? Number(renter.monthlyIncome) ?? 0,
    creditScore: verif.credit?.detail?.score ?? 0,
    pets: { cats: renter.cats, dogs: renter.dogs }, smoker: renter.smoker, occupants: renter.occupants,
    subsidy: renter.subsidy, subsidyAmount: renter.subsidyAmount, altProofOfPayment: renter.altProofOfPayment,
  };
}

export function missingSteps(renter, verif) {
  const out = [];
  if (!String(renter.fullName || '').trim()) out.push('Add your full legal name');
  if (verif.identity?.status !== 'verified') out.push('Verify your ID');
  if (verif.credit?.status !== 'verified') out.push('Get your credit report');
  if (verif.income?.status !== 'verified') out.push('Verify your income');
  return out;
}

export async function render(root, ctx, id) {
  const l = await ctx.api.listing(id);
  if (!l) {
    root.append(h('div', { class: 'page narrow' }, empty('home', 'This home isn’t listed', 'It may have been rented or taken down.', h('a', { class: 'btn', href: '#/' }, 'Explore homes'))));
    return;
  }
  const [host, reviews] = l.ownerId ? await Promise.all([ctx.api.publicProfile(l.ownerId), ctx.api.reviewsFor(l.ownerId)]) : [null, []];
  const hostSrc = host?.avatarUrl ? await ctx.api.photoSrc(host.avatarUrl) : '';
  let renter = null, verif = {}, myApp = null;
  if (ctx.session && l.verified && !l.mine) {
    [renter, verif] = await Promise.all([ctx.api.renterProfile(), ctx.api.verifications()]);
    myApp = (await ctx.api.myApplications()).find((a) => a.listingId === l.id && OPEN.includes(a.status)) || null;
  }

  const page = h('div', { class: 'page medium' });
  root.append(page);

  // ---- title row
  page.append(h('div', { class: 'spread', style: 'align-items:flex-end; flex-wrap:wrap' },
    h('div', {}, h('h1', {}, l.title), h('p', { class: 'muted', style: 'margin-top:6px' }, l.verified ? `${l.address}, ${l.city}` : `${l.city}. Exact address not given.`)),
    h('div', { class: 'row' },
      saveBtn(ctx, l),
      h('button', { class: 'textbtn row', type: 'button', onclick: () => reportSheet(ctx, l) }, icon('flag', 'sm'), 'Report'))));

  // ---- gallery
  const photos = l.photos || [];
  const gal = h('div', { class: `gallery${photos.length < 5 ? ' one' : ''}` });
  if (photos.length >= 5) photos.slice(0, 5).forEach((p, i) => gal.append(h('div', {}, media(ctx, l, p, { alt: i === 0 ? l.title : '' }))));
  else gal.append(h('div', {}, media(ctx, l, photos[0], { alt: l.title, wide: true })));
  if (photos.length > 1) gal.append(h('button', { class: 'btn plain small all', type: 'button', onclick: () => allPhotos(ctx, l) }, `Show all ${photos.length} photos`));
  page.append(gal);
  if (!photos.length && l.verified) page.append(h('p', { class: 'small muted', style: 'margin-top:8px' }, 'Drawing made from the listing’s details. The landlord hasn’t added photos yet.'));

  // ---- main column
  const main = h('div', { class: 'lst-main' });
  const side = h('aside', { class: 'lst-side' });
  page.append(h('div', { class: 'lst' }, main, side));

  const kind = l.type === 'room' ? 'Private room' : 'Entire home';
  main.append(h('section', {},
    h('h2', {}, `${kind} in ${l.city}`),
    h('p', { class: 'facts' }, [bedsText(l), bathsText(l.baths), l.sqft ? `${l.sqft.toLocaleString()} sq ft` : null].filter(Boolean).join(', ')),
    h('div', { class: 'row wrap', style: 'margin-top:12px' },
      l.verified ? h('span', { class: 'tag ok' }, icon('check'), 'Verified landlord') : h('span', { class: 'tag warn' }, 'Unverified listing'),
      l.rating ? h('span', { class: 'tag' }, icon('star'), `${Number(l.rating).toFixed(1)} landlord rating`) : null,
      h('span', { class: 'tag' }, availableText(l.availableFrom)))));

  if (!l.verified) {
    main.append(h('section', {}, h('div', { class: 'note warn' },
      h('p', {}, h('strong', {}, 'Lintel hasn’t checked this listing. '), `Someone found it on ${l.source === 'facebook' ? 'Facebook Marketplace' : l.source === 'craigslist' ? 'Craigslist' : 'another site'} and added the link. We don’t know who posted it, whether they own the home, or whether the price and details are real.`),
      h('ul', {}, h('li', {}, 'Never pay a deposit or fee before seeing the home in person and signing a lease.'), h('li', {}, 'Be wary of rent far below nearby homes, or a landlord who can’t meet.'), h('li', {}, 'Don’t send ID scans or bank details by message.')))));
  } else if (host) {
    main.append(h('section', {}, h('a', { class: 'host-line', href: `#/u/${host.id}` }, avatar(host, 'lg', hostSrc),
      h('div', {}, h('h3', {}, `Listed by ${host.displayName || 'a Lintel landlord'}`),
        h('p', { class: 'muted dense' }, [host.ownerVerified ? 'ID and ownership verified' : host.identityVerified ? 'ID verified' : null, host.createdAt ? `landlord on Lintel since ${new Date(host.createdAt).getFullYear()}` : null].filter(Boolean).join(', '))))));
  }

  // highlights
  const hl = [];
  const station = STATIONS.map((s) => [s, distanceMiles(s, l)]).sort((a, b) => a[1] - b[1])[0];
  if (station && station[1] <= 1) hl.push(['train', `${Math.max(1, Math.round(station[1] * 20))} min walk to ${station[0].name}`, 'Trains to San Francisco and San Jose.']);
  const rp = PLACES.find((p) => p.id === 'research-park');
  const rpMin = commuteMinutes(distanceMiles(rp, l)).bike;
  if (rpMin <= 20) hl.push(['bike', `${rpMin} min by bike to Stanford Research Park`, 'Estimate from straight-line distance.']);
  if (l.leaseMonths?.some((m) => m < 12)) hl.push(['short', `Leases of ${l.leaseMonths.join(' or ')} months`, 'Good for internships and short stays.']);
  if (l.laundry === 'unit') hl.push(['washer', 'Washer and dryer in the unit', null]);
  if (l.cats || l.dogs !== 'none') hl.push(['paw', 'Pets welcome', l.dogs === 'any' ? 'Cats and dogs of any size.' : l.dogs === 'small' ? 'Small dogs and cats.' : 'Cats allowed.']);
  if (hl.length) main.append(h('section', {}, h('div', { class: 'highlights' }, ...hl.slice(0, 3).map(([ic, t, s]) => h('div', { class: 'highlight' }, icon(ic), h('div', {}, h('h3', {}, t), s ? h('p', { class: 'muted dense' }, s) : null))))));

  main.append(h('section', {}, h('p', { style: 'white-space:pre-line' }, l.description || 'No description yet.')));

  // amenities
  const have = AMENITIES.map(([k, ic, fn]) => [ic, fn(l)]).filter(([, t]) => t);
  const lacking = AMENITIES.filter(([k, , fn]) => !fn(l)).map(([, ic, , label]) => [ic, label]);
  main.append(h('section', {}, h('h2', {}, 'What this place offers'),
    have.length ? h('div', { class: 'amen' }, ...have.slice(0, 8).map(([ic, t]) => h('div', {}, icon(ic), t))) : h('p', { class: 'muted', style: 'margin-top:12px' }, 'No amenities listed.'),
    h('button', { class: 'btn plain', style: 'margin-top:24px', type: 'button', onclick: () => sheet({ title: 'What this place offers', body: h('div', {},
      h('section', {}, h('h3', {}, 'Included'), h('div', { class: 'amen' }, ...have.map(([ic, t]) => h('div', {}, icon(ic), t)))),
      lacking.length ? h('section', {}, h('h3', {}, 'Not included'), h('div', { class: 'amen' }, ...lacking.map(([ic, t]) => h('div', { class: 'off' }, icon(ic), h('span', {}, t))))) : null) }) },
    `Show all ${AMENITIES.length} amenities`)));

  // standards
  if (l.verified && l.standards) {
    const s = l.standards;
    main.append(h('section', {}, h('h2', {}, 'What this landlord checks'),
      h('p', { class: 'muted', style: 'margin-top:6px' }, 'Set before anyone applied. Every applicant is measured against the same standards, in the order they apply.'),
      h('div', { class: 'std' },
        h('div', {}, h('b', { class: 'num' }, `${s.incomeMultiple}× rent`), h('span', { class: 'muted dense' }, `Monthly income of ${money(l.rent * s.incomeMultiple)} or more`)),
        h('div', {}, h('b', { class: 'num' }, `${s.minCredit}+`), h('span', { class: 'muted dense' }, 'Credit score, from one shared report')),
        h('div', {}, h('b', { class: 'num' }, plural(s.maxOccupants, 'person', 'people')), h('span', { class: 'muted dense' }, 'Most who can live here')),
        h('div', {}, h('b', {}, s.smokingAllowed ? 'Smoking OK' : 'No smoking'), h('span', { class: 'muted dense' }, 'Assistance animals are always allowed'))),
      h('div', { class: 'note', style: 'margin-top:16px' },
        h('p', {}, h('strong', {}, 'Housing vouchers are welcome here. '), 'With a rent subsidy, your income is measured against the part of rent you pay, and you can offer other proof of payment instead of a credit score.'),
        h('p', {}, 'A background check happens only after a conditional yes and with your consent. Arrests without a conviction, and sealed, dismissed or juvenile records, are never shown to the landlord.'))));
  }

  // commute
  const placeSel = h('select', { class: 'input', 'aria-label': 'Commute to' }, ...PLACES.map((p) => h('option', { value: p.id, selected: p.id === (ctx.filters.near?.place || 'tesla-deer-creek') }, p.name)));
  const commuteOut = h('div', { class: 'std' });
  const drawCommute = () => {
    const p = PLACES.find((x) => x.id === placeSel.value);
    const m = commuteMinutes(distanceMiles(p, l));
    commuteOut.replaceChildren(
      h('div', {}, h('b', { class: 'num' }, `${m.bike} min`), h('span', { class: 'muted dense' }, 'By bike')),
      h('div', {}, h('b', { class: 'num' }, `${m.drive} min`), h('span', { class: 'muted dense' }, 'By car, without traffic')),
      h('div', {}, h('b', { class: 'num' }, `${m.transit} min`), h('span', { class: 'muted dense' }, 'By bus or train, roughly')),
      h('div', {}, h('b', { class: 'num' }, `${distanceMiles(p, l).toFixed(1)} mi`), h('span', { class: 'muted dense' }, 'Straight line')));
  };
  placeSel.onchange = drawCommute;
  drawCommute();
  main.append(h('section', {}, h('h2', {}, 'Your commute'), h('div', { style: 'margin-top:16px; max-width:360px' }, placeSel), commuteOut,
    h('p', { class: 'small muted', style: 'margin-top:12px' }, 'Estimates from distance. Check a maps app before you sign.')));

  // location
  const mapEl = h('div', { class: 'mini-map map', role: 'region', 'aria-label': 'Map' });
  main.append(h('section', {}, h('h2', {}, 'Where you’ll be'), h('p', { class: 'muted', style: 'margin-top:6px' }, l.verified ? `${l.address}, ${l.city}` : `Somewhere in ${l.city}`), mapEl));
  requestAnimationFrame(() => listingMap(mapEl, ctx, [l], { single: true, zoom: l.verified ? 15 : 13 }));

  // reviews
  if (l.verified) {
    const avg = reviews.length ? reviews.reduce((a, r) => a + r.stars, 0) / reviews.length : 0;
    main.append(h('section', {}, h('h2', {}, reviews.length ? `${avg.toFixed(1)} from ${plural(reviews.length, 'renter review')}` : 'Reviews'),
      reviews.length ? h('div', {}, ...reviews.slice(0, 4).map((r) => h('div', { class: 'review' },
        h('div', { class: 'who' }, avatar(r.author), h('div', {}, h('b', { class: 'dense' }, r.author?.displayName || 'Renter'), h('div', { class: 'row small muted' }, stars(r.stars), dateText(r.createdAt, { month: 'long', year: 'numeric' })))),
        h('p', { class: 'dense' }, r.body))))
        : h('p', { class: 'muted', style: 'margin-top:8px' }, 'No reviews yet. Renters can review a landlord after signing a lease through Lintel.'),
      reviews.length > 4 && host ? h('a', { class: 'btn plain', style: 'margin-top:24px', href: `#/u/${host.id}` }, `Show all ${reviews.length} reviews`) : null));
  }

  // ---- apply card
  const panel = applyPanel(ctx, l, { renter, verif, myApp, host });
  side.append(panel.card);
  document.body.classList.add('has-bar');
  root.append(h('div', { class: 'mobile-bar' }, h('div', {}, h('div', { class: 'num' }, h('b', {}, money(l.rent)), ' month'), h('div', { class: 'small muted' }, availableText(l.availableFrom))), panel.mobile));
}

function saveBtn(ctx, l) {
  const label = h('span', {}, ctx.saved.has(l.id) ? 'Saved' : 'Save');
  const b = h('button', { class: 'textbtn row', type: 'button', 'aria-pressed': String(ctx.saved.has(l.id)) }, icon('heart', 'sm'), label);
  b.onclick = async () => { await ctx.toggleSave(l.id, b); label.textContent = ctx.saved.has(l.id) ? 'Saved' : 'Save'; };
  return b;
}

function applyPanel(ctx, l, { renter, verif, myApp, host }) {
  const costs = h('div', { class: 'costs num' },
    h('div', {}, h('span', {}, 'First month'), h('span', {}, money(l.rent))),
    h('div', {}, h('span', {}, 'Security deposit'), h('span', {}, money(l.deposit))),
    l.verified ? h('div', {}, h('span', {}, 'Application fee'), h('span', {}, l.appFee ? money(l.appFee) : 'None')) : null,
    h('div', { class: 'total' }, h('span', {}, 'Due at move-in'), h('span', {}, money(l.rent + l.deposit + (l.verified ? l.appFee : 0)))));
  const card = h('div', { class: 'applycard' }, h('div', { class: 'price num' }, h('b', {}, money(l.rent)), ' month'), costs);
  let mobile;
  const btn = (text, onclick, cls = 'btn block') => h('button', { class: cls, type: 'button', onclick }, text);

  if (!l.verified) {
    const a = h('a', { class: 'btn block dark', href: l.sourceUrl, target: '_blank', rel: 'noopener noreferrer nofollow' }, 'Open the original listing', icon('ext', 'sm'));
    card.append(a, h('p', { class: 'small muted', style: 'margin-top:12px' }, 'You’ll leave Lintel. Applications, checks and protections here don’t apply there.'));
    mobile = h('a', { class: 'btn', href: l.sourceUrl, target: '_blank', rel: 'noopener noreferrer nofollow' }, 'Open original');
    return { card, mobile };
  }
  if (l.mine) {
    card.append(h('p', { class: 'dense', style: 'margin-bottom:12px' }, 'This is your listing.'), h('a', { class: 'btn block', href: `#/host/listing/${l.id}` }, 'See applicants'), h('a', { class: 'btn block quiet', style: 'margin-top:8px', href: `#/host/edit/${l.id}` }, 'Edit listing'));
    mobile = h('a', { class: 'btn', href: `#/host/listing/${l.id}` }, 'See applicants');
    return { card, mobile };
  }
  if (l.status === 'rented') {
    card.append(h('div', { class: 'note' }, 'This home has been rented.'));
    mobile = h('a', { class: 'btn quiet', href: '#/' }, 'Explore homes');
    return { card, mobile };
  }

  const startApply = () => {
    if (!ctx.requireSignIn('Sign in to apply. You’ll build one renter profile and reuse it everywhere.')) return;
    const missing = missingSteps(renter, verif);
    if (missing.length) { ctx.go('#/renter'); return; }
    applySheet(ctx, l, renter, verif);
  };
  let primary;
  if (myApp) {
    card.append(h('div', { class: 'note ok', style: 'margin-bottom:12px' }, h('p', {}, h('strong', {}, `You applied on ${shortDate(myApp.receivedAt)}. `), 'Track it under Applications.')));
    primary = h('a', { class: 'btn block', href: '#/applications' }, 'View your application');
    mobile = h('a', { class: 'btn', href: '#/applications' }, 'Your application');
  } else if (!ctx.session) {
    primary = btn('Apply with your profile', startApply);
    mobile = btn('Apply', startApply, 'btn');
  } else {
    const missing = missingSteps(renter, verif);
    if (missing.length) {
      card.append(h('div', { class: 'note', style: 'margin-bottom:12px' }, h('p', {}, h('strong', {}, 'Before you can apply')), h('ul', {}, ...missing.map((m) => h('li', {}, m)))));
      primary = h('a', { class: 'btn block', href: '#/renter' }, 'Finish your renter profile');
      mobile = h('a', { class: 'btn', href: '#/renter' }, 'Finish profile');
    } else {
      const m = meetsStandards(renterPreview(renter, verif), l.standards, l.rent);
      card.append(m.meets
        ? h('div', { class: 'note ok', style: 'margin-bottom:12px' }, h('p', {}, h('strong', {}, 'You meet this landlord’s standards.')))
        : h('div', { class: 'note warn', style: 'margin-bottom:12px' }, h('p', {}, h('strong', {}, 'You can still apply, but you don’t meet every standard:')), h('ul', {}, ...m.reasons.map((r) => h('li', {}, r)))));
      primary = btn('Apply with your profile', startApply);
      mobile = btn('Apply', startApply, 'btn');
    }
  }
  card.append(primary,
    h('div', { class: 'cols-2', style: 'margin-top:8px; gap:8px' },
      btn('Message', () => messageSheet(ctx, l, host), 'btn quiet small'),
      btn('Request a tour', () => tourSheet(ctx, l, host), 'btn quiet small')),
    h('p', { class: 'small muted', style: 'margin-top:14px; text-align:center' }, 'Renters pay Lintel nothing. The landlord pays a fee when a lease is signed.'));
  return { card, mobile };
}

function applySheet(ctx, l, renter, verif) {
  const shared = sharedRows({
    name: renter.fullName, creditScore: verif.credit?.detail?.score, bureau: verif.credit?.detail?.bureau, monthlyIncome: verif.income?.detail?.monthlyIncome,
    occupants: renter.occupants, moveIn: renter.moveIn, pets: { cats: renter.cats, dogs: renter.dogs }, smoker: renter.smoker,
    subsidy: renter.subsidy, subsidyAmount: renter.subsidyAmount, altProofOfPayment: renter.altProofOfPayment, optional: chosenOptional(renter),
  });
  const err = h('p', { class: 'err', role: 'alert' });
  const send = h('button', { class: 'btn', type: 'button' }, 'Send application');
  const s = sheet({
    title: 'Apply with your profile',
    body: h('div', {},
      h('section', {}, h('h3', {}, l.title), h('p', { class: 'muted dense' }, `${money(l.rent)} a month, ${availableText(l.availableFrom).replace(/^./, (c) => c.toLowerCase())}`)),
      h('section', {}, h('h3', {}, 'What the landlord will see'), h('dl', { class: 'kv' }, ...shared.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
      h('section', {}, h('h3', {}, 'What stays private'), h('p', { class: 'muted dense', style: 'margin-top:6px' }, 'Your email, budget, ID images and numbers, credit report details, and any lifestyle answers you didn’t choose to share. You can change what you share in your renter profile.')),
      err),
    foot: [h('a', { class: 'link', href: '#/renter', onclick: () => s.close() }, 'Edit what you share'), send],
  });
  send.onclick = async () => {
    send.disabled = true;
    try { await ctx.api.apply(l.id); s.close(); toast('Application sent'); ctx.go('#/applications'); }
    catch (e) { err.textContent = errorText(e); send.disabled = false; }
  };
}

export function chosenOptional(r) {
  const o = {};
  if (r.share.employer && r.employer) o.employer = r.employer;
  for (const k of ['schedule', 'social', 'guests', 'about']) if (r.share[k] && r.lifestyle[k]) o[k] = r.lifestyle[k];
  if (r.share.wfh) o.wfh = r.lifestyle.wfh ? 'Works from home' : 'Works on site';
  return o;
}

function messageSheet(ctx, l, host, prefill = '') {
  if (!ctx.requireSignIn('Sign in to message landlords.')) return;
  const ta = h('textarea', { maxlength: 2000, autofocus: true, placeholder: `Hi ${host?.displayName?.split(' ')[0] || 'there'}, I’m interested in your place…` }, prefill);
  ta.value = prefill;
  const err = h('p', { class: 'err', role: 'alert' });
  const send = h('button', { class: 'btn', type: 'button' }, 'Send message');
  const s = sheet({ title: `Message ${host?.displayName || 'the landlord'}`, body: h('div', {}, field('Message', ta, 'Keep payment and ID details out of messages.'), err), foot: [h('span'), send] });
  send.onclick = async () => {
    send.disabled = true;
    try { const t = await ctx.api.send({ listingId: l.id, body: ta.value }); s.close(); toast('Message sent'); ctx.go(`#/inbox/${t}`); }
    catch (e) { err.textContent = errorText(e); send.disabled = false; }
  };
}

function tourSheet(ctx, l, host) {
  if (!ctx.requireSignIn('Sign in to request a tour.')) return;
  const next = (dow, hour) => { const d = new Date(); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7 || 7)); d.setHours(hour, 0, 0, 0); return d; };
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const times = [next(6, 11), next(6, 15), next(0, 13)].map((d) => h('input', { type: 'datetime-local', value: local(d) }));
  const go = h('button', { class: 'btn', type: 'button' }, 'Continue');
  const s = sheet({ title: 'Request a tour', body: h('div', {}, h('p', { class: 'muted', style: 'margin-top:16px' }, 'Suggest three times. We’ll put them in a message you can edit before sending.'), ...times.map((t, i) => field(`Option ${i + 1}`, t))), foot: [h('span'), go] });
  go.onclick = () => {
    const fmt = (v) => new Date(v).toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const list = times.filter((t) => t.value).map((t) => `• ${fmt(t.value)}`).join('\n');
    s.close();
    messageSheet(ctx, l, host, `Hi! I’d like to see ${l.title}. Would any of these times work?\n${list}`);
  };
}

function allPhotos(ctx, l) {
  sheet({ title: 'All photos', wide: true, body: h('div', { style: 'display:grid; gap:8px; padding-top:16px' }, ...l.photos.map((p, i) => h('div', { style: 'border-radius:8px; overflow:hidden' }, media(ctx, l, p, { alt: `${l.title}, photo ${i + 1}` })))) });
}

export function reportSheet(ctx, l, targetType) {
  if (!ctx.requireSignIn('Sign in to report a listing.')) return;
  const reasons = ['It looks like a scam', 'It’s already rented or the details are wrong', 'The wording is discriminatory', 'The landlord asked about a protected trait or refused a voucher', 'Something else'];
  let pick = reasons[0];
  const more = h('textarea', { maxlength: 2000, placeholder: 'Anything else we should know (optional)' });
  const send = h('button', { class: 'btn', type: 'button' }, 'Send report');
  const s = sheet({ title: targetType === 'profile' ? 'Report this profile' : 'Report this listing', body: h('div', {},
    h('div', { role: 'radiogroup', style: 'padding-top:8px' }, ...reasons.map((r, i) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'rr', checked: i === 0, onchange: () => { pick = r; } }), h('span', {}, r)))),
    field('Details', more),
    h('p', { class: 'small muted', style: 'margin-top:12px' }, 'You can also contact the California Civil Rights Department or HUD about housing discrimination.')), foot: [h('span'), send] });
  send.onclick = async () => {
    try { await ctx.api.report({ targetType: targetType || (l.verified ? 'listing' : 'found_listing'), targetId: l.id, reason: `${pick}${more.value.trim() ? `: ${more.value.trim()}` : ''}` }); s.close(); toast('Report sent. Thank you.'); }
    catch (e) { toast(errorText(e)); }
  };
}

export { OPTIONAL_LABELS, facade };
