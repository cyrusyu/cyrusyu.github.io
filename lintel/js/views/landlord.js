import { h, field, check, toast, money, dateText, facade, bedsText } from '../ui.js';
import { LISTINGS } from '../data/listings.js';
import { meetsStandards } from '../rules/screening.js';
import { APPLICATION_FEE_CAP, maxDeposit, commission } from '../rules/money.js';
import { checkListingText } from '../rules/fairHousing.js';
import { conditionalApprove, runBackgroundCheck, assess, canDecideOnRecord, approve, deny, signLease } from '../applicationFlow.js';
import { ATTESTATIONS, LANDLORD_CITIES, buildLandlordListing, denialReasons, emptyListingForm, queueFor, blockedByEarlier, EARLIER_APPLICANT } from '../landlord.js';
import { timeline } from './timeline.js';
import { OPTIONAL_LABELS } from '../apply.js';

export function render(root, ctx, sub, id) {
  const ll = ctx.state.landlord;
  if (ll.identity !== 'verified' || ll.ownership !== 'verified') return verifyView(root, ctx);
  if (sub === 'new') return newListingView(root, ctx);
  if (sub === 'listing' && id) return queueView(root, ctx, id);
  return dashboard(root, ctx);
}

const managed = (ctx) => [...ctx.state.myListings, ...LISTINGS.filter((l) => ctx.state.landlord.manages.includes(l.id))];

function verifyView(root, ctx) {
  const ll = ctx.state.landlord;
  const step = (title, text, key, label) => h('section', { class: 'panel' },
    h('div', { class: 'step-head' }, h('h2', {}, title), ll[key] === 'verified' ? h('span', { class: 'badge ok' }, 'Verified (demo)') : null),
    h('p', {}, text),
    ll[key] === 'verified' ? null : h('button', { class: 'btn', onclick: () => { ll[key] = 'verified'; ctx.save(); ctx.rerender(); toast('Verified (demo)'); } }, label));
  root.append(h('div', { class: 'steps' },
    h('div', {}, h('h1', {}, 'Verify before you list'), h('p', { class: 'muted' }, 'Renters on Lintel only see landlords who’ve proven who they are and that they can rent the home. It protects them from scams, and it’s why they trust your listing.')),
    h('section', { class: 'panel' }, field('Your name or company', h('input', { value: ll.name, autocomplete: 'name', oninput: (e) => { ll.name = e.target.value; ctx.save(); } }))),
    step('Identity', 'A photo ID and a selfie, checked by an identity provider.', 'identity', 'Verify my ID (demo)'),
    step('Ownership or authority to rent', 'A deed, property tax bill or management agreement, matched against Santa Clara or San Mateo County records.', 'ownership', 'Verify ownership (demo)')));
}

function dashboard(root, ctx) {
  const rate = ctx.state.settings.commissionRate;
  const list = managed(ctx);
  root.append(
    h('div', { class: 'step-head' }, h('h1', {}, 'Your listings'), h('a', { class: 'btn', href: '#/landlord/new' }, 'New listing')),
    h('div', { class: 'results', style: 'margin-top:16px' }, ...list.map((l) => {
      const q = queueFor(ctx.state.applications, l.id);
      const waiting = q.filter((a) => ['submitted', 'conditional', 'review', 'cleared', 'approved'].includes(a.status)).length;
      return h('a', { class: 'card', href: `#/landlord/listing/${l.id}` }, facade(l), h('div', { class: 'body' },
        h('div', { class: 'price num' }, money(l.rent), h('small', {}, ' /month')),
        h('div', { class: 'title' }, l.title),
        h('div', { class: 'meta' }, `${l.address}, ${l.city}`),
        h('div', { class: 'tags' }, h('span', { class: `badge ${waiting ? 'info' : 'ok'}` }, `${q.length} application${q.length === 1 ? '' : 's'}${waiting ? `, ${waiting} open` : ''}`), l.mine ? null : h('span', { class: 'badge warn' }, 'Sample'))));
    })),
    h('section', { class: 'panel', style: 'margin-top:24px' },
      h('h2', {}, 'How Lintel charges'),
      h('p', {}, `Listing is free. When a lease is signed through Lintel, you pay ${Math.round(rate * 1000) / 10}% of the first month’s rent (${money(commission(3000, rate))} on a ${money(3000)} home). Renters never pay Lintel.`),
      h('p', { class: 'hint' }, 'Placement fees are collected through Lintel’s California-licensed broker of record (DRE license number shown here at launch).')));
}

function newListingView(root, ctx) {
  const f = emptyListingForm();
  const flagsBox = h('div', { 'aria-live': 'polite' });
  const moneyHint = h('div', { class: 'hint' });
  const errsBox = h('div', { role: 'alert' });

  const paintFlags = () => {
    const flags = checkListingText(`${f.title}\n${f.description}`);
    flagsBox.replaceChildren(...(flags.length ? [h('ul', { class: 'flags' }, ...flags.map((x) => h('li', {}, h('strong', {}, `“${x.phrase}”: `), x.why)))] : []));
  };
  const paintMoney = () => {
    const rent = Number(f.rent) || 0;
    moneyHint.textContent = rent ? `Deposit limit: ${money(maxDeposit(rent, f.attest.smallLandlord))}. Screening fee limit: ${money(APPLICATION_FEE_CAP)} (renters with a Lintel report pay none).` : 'California limits deposits to one month’s rent for most landlords.';
  };
  const txt = (key, attrs = {}, after) => h('input', { value: f[key], ...attrs, oninput: (e) => { f[key] = e.target.value; after?.(); } });
  const sel = (key, opts) => { const s = h('select', { onchange: (e) => { f[key] = e.target.value; } }, ...opts.map(([v, t]) => h('option', { value: v }, t))); s.value = f[key]; return s; };
  const box = (key, label) => check(label, { checked: f[key], onchange: (e) => { f[key] = e.target.checked; } });

  const submit = (e) => {
    e.preventDefault();
    const r = buildLandlordListing(f, { verified: true });
    errsBox.replaceChildren(...r.errors.map((m) => h('p', { class: 'err' }, m)), ...(r.flags.length ? [h('p', { class: 'err' }, 'Rewrite the highlighted wording above before publishing.')] : []));
    if (!r.listing) { errsBox.scrollIntoView({ block: 'center' }); return; }
    ctx.state.myListings.unshift(r.listing);
    ctx.save();
    toast('Listing published');
    ctx.go(`#/landlord/listing/${r.listing.id}`);
  };

  root.append(h('form', { class: 'steps', onsubmit: submit, novalidate: true },
    h('div', {}, h('h1', {}, 'New listing'), h('p', { class: 'muted' }, 'Describe the home, not the tenant you imagine. Lintel checks your wording as you type.')),
    h('section', { class: 'panel' }, h('h2', {}, 'The home'),
      field('Title', txt('title', { maxlength: 80, placeholder: 'Bright 1BR near Cal Ave' }, paintFlags)),
      h('div', { class: 'row' }, field('Street address', txt('address')), field('City', sel('city', LANDLORD_CITIES.map((c) => [c, c])))),
      h('div', { class: 'row' },
        field('Type', sel('type', [['entire', 'Entire place'], ['room', 'Private room']])),
        field('Bedrooms', sel('beds', [['0', 'Studio'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4+']])),
        field('Baths', sel('baths', [['1', '1'], ['1.5', '1.5'], ['2', '2'], ['3', '3']])),
        field('Square feet', txt('sqft', { type: 'number', min: 0 }))),
      h('div', { class: 'row' }, field('Available from', txt('availableFrom', { type: 'date' })), field('Lease length', sel('leaseMonths', [['12', '12 months'], ['6', '6 months'], ['24', '24 months'], ['3', '3 months']]))),
      h('label', {}, 'Description', h('textarea', { rows: 5, maxlength: 1500, oninput: (e) => { f.description = e.target.value; paintFlags(); } })),
      flagsBox),
    h('section', { class: 'panel' }, h('h2', {}, 'Features'),
      h('div', { class: 'row' }, field('Laundry', sel('laundry', [['unit', 'In unit'], ['shared', 'Shared'], ['none', 'None']])), field('Dogs', sel('dogs', [['none', 'No dogs'], ['small', 'Small dogs'], ['any', 'Any size']]))),
      h('div', { class: 'checks', style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px' },
        box('cats', 'Cats OK'), box('parking', 'Parking'), box('ev', 'EV charging'), box('ac', 'Air conditioning'), box('dishwasher', 'Dishwasher'),
        box('utilitiesIncluded', 'Utilities included'), box('furnished', 'Furnished'), box('stepFree', 'Step-free or elevator')),
      h('p', { class: 'hint' }, 'Pet rules never apply to assistance animals.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Rent and upfront costs'),
      h('div', { class: 'row' }, field('Monthly rent', txt('rent', { type: 'number', min: 0, step: 50 }, paintMoney)), field('Security deposit', txt('deposit', { type: 'number', min: 0, step: 50 })), field('Screening fee without a Lintel report', txt('appFee', { type: 'number', min: 0, max: APPLICATION_FEE_CAP }))),
      moneyHint),
    h('section', { class: 'panel' }, h('h2', {}, 'Your standards'),
      h('p', { class: 'muted' }, 'Set these now. Every applicant is measured against the same standards, and you can’t change them for one person.'),
      h('div', { class: 'row' },
        field('Income, times the renter’s share of rent', sel('incomeMultiple', [['2', '2×'], ['2.5', '2.5×'], ['3', '3×']])),
        field('Minimum credit score', txt('minCredit', { type: 'number', min: 300, max: 850 })),
        field('Most people who can live here', txt('maxOccupants', { type: 'number', min: 1, max: 12 }), 'California generally allows two per bedroom plus one.')),
      box('smokingAllowed', 'Smoking allowed'),
      h('p', { class: 'hint' }, 'Renters with a housing subsidy can show other proof of payment instead of a credit score, and their income is compared with only the part of rent they pay.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Your commitments'),
      ...Object.entries(ATTESTATIONS).map(([k, t]) => h('div', { class: 'field' }, check(t, { checked: f.attest[k], onchange: (e) => { f.attest[k] = e.target.checked; } }))),
      h('div', { class: 'field' }, check('I’m a small landlord (I own no more than two rental properties with four units in total), so I may take up to two months’ deposit.', { checked: f.attest.smallLandlord, onchange: (e) => { f.attest.smallLandlord = e.target.checked; paintMoney(); } }))),
    errsBox,
    h('div', {}, h('button', { class: 'btn big', type: 'submit' }, 'Publish listing'))));
  paintMoney();
}

function queueView(root, ctx, id) {
  const l = managed(ctx).find((x) => x.id === id);
  if (!l) { root.append(h('div', { class: 'panel empty' }, h('h1', {}, 'Listing not found'), h('a', { class: 'btn', href: '#/landlord' }, 'Back to your listings'))); return; }
  const q = queueFor(ctx.state.applications, l.id);
  for (const a of q) if (!a.meets) a.meets = meetsStandards(a.shared, l.standards, l.rent);
  const leased = q.some((a) => a.status === 'leased');
  const tbody = h('tbody');
  q.forEach((a, i) => tbody.append(row(a, i + 1, q, l, ctx, leased)));
  root.append(
    h('p', {}, h('a', { href: '#/landlord' }, 'Your listings')),
    h('div', { class: 'step-head' }, h('h1', {}, l.title), h('span', { class: 'muted' }, `${money(l.rent)}/month · ${bedsText(l)}`)),
    h('div', { class: 'callout' }, h('p', {}, 'Applicants are listed in the order they applied, and you decide on them in that order. You see only what screening needs plus what each renter chose to share.')),
    q.length ? h('div', { class: 'panel', style: 'overflow-x:auto' }, h('table', { class: 'queue' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Order'), h('th', {}, 'Received'), h('th', {}, 'Applicant'), h('th', {}, 'Standards'), h('th', {}, 'Status'))), tbody))
      : h('div', { class: 'panel empty' }, h('h2', {}, 'No applications yet'), h('p', { class: 'muted', style: 'margin-inline:auto' }, 'Renters who apply will appear here in the order they arrive.')));
}

const STATUS = { submitted: 'New', conditional: 'Conditional yes', review: 'Record review', cleared: 'Check clear', approved: 'Approved', leased: 'Lease signed', denied: 'Declined', withdrawn: 'Withdrawn' };

function row(a, n, q, l, ctx, leased) {
  const s = a.shared;
  const tr = h('tr', {},
    h('td', { class: 'num' }, n),
    h('td', { class: 'num' }, new Date(a.receivedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })),
    h('td', {}, h('strong', {}, s.name), a.mine ? h('span', { class: 'badge info', style: 'margin-left:6px' }, 'You, as renter') : null),
    h('td', {}, h('span', { class: `badge ${a.meets.meets ? 'ok' : 'warn'}` }, a.meets.meets ? 'Meets all' : `${a.meets.reasons.length} not met`)),
    h('td', {}, STATUS[a.status] || a.status));
  const detail = h('tr', {}, h('td', { colspan: 5 }, h('div', { class: 'app-detail' }, ...details(a, q, l, ctx, leased))));
  const frag = document.createDocumentFragment();
  frag.append(tr, detail);
  return frag;
}

function details(a, q, l, ctx, leased) {
  const s = a.shared;
  const act = (fn, msg) => () => { try { fn(); ctx.save(); ctx.rerender(); toast(msg); } catch (err) { toast(err.message); } };
  const facts = h('dl', { class: 'kv', style: 'max-width:520px' },
    h('dt', {}, 'ID'), h('dd', {}, 'Verified'),
    h('dt', {}, 'Monthly income'), h('dd', { class: 'num' }, `${money(s.monthlyIncome)} (verified)`),
    h('dt', {}, 'Credit'), h('dd', {}, s.subsidy && s.altProofOfPayment ? 'Rent subsidy: other proof of payment instead of a score' : `${s.creditScore} (${s.bureau})`),
    ...(s.subsidy ? [h('dt', {}, 'Subsidy pays'), h('dd', { class: 'num' }, `${money(s.subsidyAmount)}/month`)] : []),
    h('dt', {}, 'People living there'), h('dd', {}, s.occupants),
    h('dt', {}, 'Move-in'), h('dd', {}, dateText(s.moveIn)),
    h('dt', {}, 'Pets'), h('dd', {}, `${s.pets.cats} cat(s), ${s.pets.dogs} dog(s)`),
    h('dt', {}, 'Smoking'), h('dd', {}, s.smoker ? 'Yes' : 'No'),
    ...Object.entries(s.optional || {}).flatMap(([k, v]) => [h('dt', {}, `${OPTIONAL_LABELS[k] || k} (shared by renter)`), h('dd', {}, v)]));
  const out = [timeline(a), facts];
  if (!a.meets.meets) out.push(h('div', { class: 'callout warn' }, h('p', {}, h('strong', {}, 'Doesn’t meet: ')), h('ul', {}, ...a.meets.reasons.map((r) => h('li', {}, r)))));

  const declineBox = () => {
    const reasons = denialReasons(a).filter((r) => r !== EARLIER_APPLICANT || leased);
    if (!reasons.length) return null;
    const picks = reasons.map((r) => ({ r, box: h('input', { type: 'checkbox' }) }));
    return h('details', { style: 'margin-top:10px' }, h('summary', {}, 'Decline'),
      h('p', { class: 'hint' }, 'You can only decline for these reasons. The renter gets a written notice with them and their rights.'),
      ...picks.map(({ r, box }) => h('label', { class: 'check', style: 'margin:6px 0' }, box, r)),
      h('button', { class: 'btn danger', style: 'margin-top:8px', onclick: act(() => deny(a, l, picks.filter((p) => p.box.checked).map((p) => p.r)), 'Declined; notice sent') }, 'Decline and send notice'));
  };

  switch (a.status) {
    case 'submitted': {
      const earlier = blockedByEarlier(q, a);
      out.push(leased ? null : earlier
        ? h('p', { class: 'hint' }, `Decide on ${earlier.shared.name} first: they applied earlier and meet your standards.`)
        : h('button', { class: 'btn', onclick: act(() => conditionalApprove(a), 'Conditional yes sent') }, 'Give a conditional yes'), declineBox());
      break;
    }
    case 'conditional':
      out.push(a.consent
        ? h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' },
          h('button', { class: 'btn', onclick: act(() => runBackgroundCheck(a), 'Background check finished') }, 'Run background check (demo)'),
          h('button', { class: 'btn ghost', onclick: act(() => approve(a), 'Approved') }, 'Approve without a check'))
        : h('p', { class: 'hint' }, 'Waiting for the renter to consent to a background check.'));
      break;
    case 'cleared':
      out.push(h('div', { class: 'callout' }, h('p', {}, `No records you may consider.${a.excludedCount ? ` ${a.excludedCount} item(s) were left out because the law doesn’t allow using them (arrests without conviction, sealed or juvenile records).` : ''}`)),
        h('button', { class: 'btn', onclick: act(() => approve(a), 'Approved') }, 'Approve'), declineBox());
      break;
    case 'review': out.push(...reviewBlock(a, l, ctx, act, declineBox)); break;
    case 'approved':
      out.push(h('p', {}, 'Lease sent. Waiting for the renter to sign.'),
        a.mine ? null : h('button', { class: 'btn ghost', onclick: act(() => signLease(a, l, ctx.state.settings.commissionRate), 'Lease signed') }, 'Sign as the demo renter'));
      break;
    case 'leased':
      out.push(h('div', { class: 'callout' }, h('p', {}, h('strong', {}, 'Lease signed. '), `Lintel fee: ${money(a.commission.amount)} (${a.commission.rate * 100}% of the first month’s rent), billed to you. The renter paid nothing to Lintel.`)));
      break;
    case 'denied':
      out.push(h('details', {}, h('summary', {}, 'Notice sent to the renter'), h('pre', { class: 'notice' }, a.notice)));
      break;
  }
  return out.filter(Boolean);
}

function reviewBlock(a, l, ctx, act, declineBox) {
  const ready = canDecideOnRecord(a);
  const form = { nature: '', timeSince: '', rehabilitation: '', relevance: '', ...(a.assessment || {}) };
  const ta = (k, label, hint) => field(label, h('textarea', { rows: 2, value: form[k], oninput: (e) => { form[k] = e.target.value; } }), hint);
  return [
    h('div', { class: 'callout warn' },
      h('p', {}, h('strong', {}, 'Records you may consider: '), a.records.map((r) => `${r.offense}, ${r.year}`).join('; ')),
      a.excludedCount ? h('p', { class: 'small' }, `${a.excludedCount} other item(s) were left out because the law doesn’t allow using them.`) : null,
      h('p', {}, `Before deciding you must look at this person’s circumstances, and give them until ${dateText(a.reviewDue.slice(0, 10))} to send information.`)),
    a.response ? h('p', {}, h('strong', {}, 'The renter wrote: '), a.response.text) : h('p', { class: 'hint' }, a.mine ? 'No response yet.' : 'No response yet. (Demo renter.)'),
    h('div', { class: 'panel' }, h('h3', {}, 'Individualized assessment'),
      ta('nature', 'What the offense was and its circumstances'), ta('timeSince', 'How long ago, and the person’s age then'),
      ta('rehabilitation', 'Evidence of rehabilitation or good tenancy since'), ta('relevance', 'Whether it shows a real risk to residents or property, and why', 'This is the reason the renter will see if you decline.'),
      h('button', { class: 'btn ghost', onclick: act(() => assess(a, form), 'Assessment saved') }, a.assessment ? 'Update assessment' : 'Save assessment')),
    ready ? null : h('p', { class: 'hint' }, 'You can decline only after saving the assessment and either getting the renter’s response or reaching the end of the 7-day window.'),
    !ready && !a.response ? h('button', { class: 'btn quiet', onclick: act(() => { a.reviewDue = new Date().toISOString(); }, 'Skipped ahead 7 days') }, 'Skip ahead 7 days (demo only)') : null,
    h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-top:10px' }, h('button', { class: 'btn', onclick: act(() => approve(a), 'Approved') }, 'Approve')),
    ready ? declineBox() : null,
  ];
}
