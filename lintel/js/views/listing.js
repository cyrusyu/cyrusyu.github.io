import { h, money, badge, facade, bedsText, dateText, toast } from '../ui.js';
import { meetsStandards } from '../rules/screening.js';
import { screeningInput } from '../store.js';
import { readyToApply, createApplication } from '../apply.js';
import { APPLICATION_FEE_CAP } from '../rules/money.js';

export function render(root, ctx, id) {
  const l = ctx.listingById(id);
  if (!l) {
    root.append(h('div', { class: 'panel empty' }, h('h1', {}, 'This listing is gone'), h('p', { class: 'muted', style: 'margin-inline:auto' }, 'It may have been rented or taken down.'), h('a', { class: 'btn', href: '#/search' }, 'Back to search')));
    return;
  }
  const amen = [[{ unit: 'Laundry in unit', shared: 'Shared laundry', none: 'No laundry' }[l.laundry], l.laundry !== 'none'], ['Parking', l.parking], ['EV charging', l.ev], ['Air conditioning', l.ac], ['Dishwasher', l.dishwasher], ['Utilities included', l.utilitiesIncluded], ['Furnished', l.furnished], ['Step-free or elevator', l.stepFree], ['Cats OK', l.cats], [l.dogs === 'small' ? 'Small dogs OK' : 'Dogs OK', l.dogs !== 'none']];

  const main = h('div', {},
    h('div', { class: 'hero' }, facade(l)),
    h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin:16px 0 8px' }, badge(l), l.rating ? h('span', { class: 'badge info' }, `Landlord rated ${l.rating.toFixed(1)} by past renters`) : null),
    h('h1', {}, l.title),
    h('p', { class: 'muted' }, `${l.address}, ${l.city}`),
    h('div', { class: 'facts num' },
      h('div', {}, h('strong', {}, bedsText(l)), h('span', {}, 'Bedrooms')),
      h('div', {}, h('strong', {}, l.baths), h('span', {}, 'Baths')),
      h('div', {}, h('strong', {}, l.sqft), h('span', {}, 'Square feet')),
      h('div', {}, h('strong', {}, dateText(l.availableFrom)), h('span', {}, 'Available')),
      h('div', {}, h('strong', {}, l.leaseMonths.map((m) => `${m} mo`).join(', ')), h('span', {}, 'Lease'))),
    h('p', {}, l.description),
    h('h2', {}, 'What’s included'),
    h('ul', { class: 'amen' }, ...amen.filter(([, on]) => on !== undefined).map(([t, on]) => h('li', { class: on ? '' : 'off' }, t))),
    l.verified ? standardsBlock(l, ctx) : null,
    h('div', { class: 'callout' }, h('p', {}, h('strong', {}, 'Housing vouchers welcome. '), 'Every home on Lintel accepts Section 8 and other rent assistance. If you have a rent subsidy, you can show other proof that you can pay instead of a credit score.')),
  );

  root.append(h('div', { class: 'listing' }, main, h('aside', { class: 'side' }, l.verified ? applyBox(l, ctx) : unverifiedBox(l))));
}

function standardsBlock(l, ctx) {
  const s = l.standards;
  const mine = meetsStandards(screeningInput(ctx.state.passport), s, l.rent);
  const hasProfile = ctx.state.passport.credit.status === 'verified' && ctx.state.passport.income.status === 'verified';
  return h('div', {},
    h('h2', {}, 'What this landlord checks'),
    h('p', { class: 'muted' }, 'Set before anyone applied, and the same for every applicant.'),
    h('dl', { class: 'kv panel' },
      h('dt', {}, 'Income'), h('dd', {}, `${s.incomeMultiple}× your share of rent (${money(l.rent * s.incomeMultiple)}/mo at full rent)`),
      h('dt', {}, 'Credit score'), h('dd', {}, `${s.minCredit} or higher, or other proof of payment with a rent subsidy`),
      h('dt', {}, 'People living here'), h('dd', {}, `Up to ${s.maxOccupants}`),
      h('dt', {}, 'Pets'), h('dd', {}, [s.petsAllowed.cats ? 'Cats OK' : 'No cats', s.petsAllowed.dogs ? 'Dogs OK' : 'No dogs'].join(', ')),
      h('dt', {}, 'Smoking'), h('dd', {}, s.smokingAllowed ? 'Allowed' : 'Not allowed'),
      h('dt', {}, 'Background check'), h('dd', {}, 'Only after a conditional yes, and only with your consent')),
    hasProfile ? h('div', { class: `callout ${mine.meets ? '' : 'warn'}` },
      h('p', {}, h('strong', {}, mine.meets ? 'Your profile meets these standards.' : 'Your profile doesn’t meet every standard yet:')),
      mine.meets ? null : h('ul', {}, ...mine.reasons.map((r) => h('li', {}, r)))) : null);
}

function applyBox(l, ctx) {
  const p = ctx.state.passport;
  const app = ctx.state.applications.find((a) => a.mine && a.listingId === l.id && a.status !== 'withdrawn');
  const ready = readyToApply(p);
  let action;
  if (app) action = h('a', { class: 'btn big', href: '#/applications' }, 'See your application');
  else if (ready) action = h('button', { class: 'btn big', onclick: () => { createApplication(ctx.state, l); ctx.save(); toast('Application sent'); ctx.go('#/applications'); } }, 'Apply with my profile');
  else action = h('a', { class: 'btn big', href: '#/passport' }, 'Finish your profile to apply');
  return h('div', { class: 'panel' },
    h('div', { class: 'rent num' }, money(l.rent), h('span', { class: 'muted small', style: 'font-weight:500' }, ' /month')),
    h('dl', { class: 'kv', style: 'margin:12px 0 16px' },
      h('dt', {}, 'Security deposit'), h('dd', { class: 'num' }, money(l.deposit)),
      h('dt', {}, 'Screening fee'), h('dd', { class: 'num' }, '$0 with your Lintel report'),
      h('dt', {}, 'Lintel fee to you'), h('dd', {}, '$0')),
    action,
    h('p', { class: 'hint', style: 'margin-top:10px' }, app ? `Applied ${dateText(app.receivedAt.slice(0, 10))}.` : ready ? 'Sends your verified ID, credit and income results, household size, move-in date, pets and smoking, plus anything you chose to share.' : 'You need a verified ID, credit report and income first. It takes a few minutes and works for every listing.'),
    h('p', { class: 'hint' }, `Without a Lintel report this landlord charges ${money(l.appFee)} (California caps screening fees at ${money(APPLICATION_FEE_CAP)}).`));
}

function unverifiedBox(l) {
  return h('div', { class: 'panel' },
    h('div', { class: 'rent num' }, money(l.rent), h('span', { class: 'muted small', style: 'font-weight:500' }, ' /month')),
    h('div', { class: 'callout warn' },
      h('p', {}, h('strong', {}, 'Not checked by Lintel. '), 'Someone pasted this in from another site. We haven’t confirmed who posted it, that they own it, or that the photos are real.'),
      h('p', {}, 'Never send money or ID before seeing the place in person and confirming the owner. A rent far below nearby homes, or a landlord who can’t meet, are common signs of a scam.')),
    h('a', { class: 'btn big', href: l.sourceUrl, target: '_blank', rel: 'noopener noreferrer nofollow' }, 'Open the original listing'),
    h('p', { class: 'hint', style: 'margin-top:10px' }, 'You apply on the original site. Are you the owner? Switch to landlord, verify, and post it to get the Verified badge.'));
}
