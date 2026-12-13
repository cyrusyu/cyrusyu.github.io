import { h, money, dateText, toast } from '../ui.js';
import { giveConsent, respond, signLease, withdraw } from '../applicationFlow.js';
import { timeline } from './timeline.js';
import { OPTIONAL_LABELS } from '../apply.js';

export function render(root, ctx) {
  const mine = ctx.state.applications.filter((a) => a.mine).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  root.append(h('h1', {}, 'Your applications'));
  if (!mine.length) {
    root.append(h('div', { class: 'panel empty' }, h('h2', {}, 'You haven’t applied anywhere yet'), h('p', { class: 'muted', style: 'margin-inline:auto' }, 'Find a verified listing and apply with your profile in one tap.'), h('a', { class: 'btn', href: '#/search' }, 'Find a place')));
    return;
  }
  for (const app of mine) root.append(card(app, ctx));
}

function card(app, ctx) {
  const l = ctx.listingById(app.listingId);
  const act = (fn) => () => { fn(); ctx.save(); ctx.rerender(); };
  let status;
  switch (app.status) {
    case 'submitted':
      status = h('p', {}, app.meets?.meets ? 'Sent. Your profile meets this landlord’s standards. Landlords review applications in the order they arrive.' : 'Sent. Your profile doesn’t meet every standard this landlord set, so they may not approve it.');
      break;
    case 'conditional':
      status = app.consent
        ? h('p', {}, 'You gave consent. The landlord is running the background check.')
        : h('div', { class: 'callout' },
          h('p', {}, h('strong', {}, 'Conditional yes. '), 'The landlord would like to rent to you, pending a background check. California law limits what they can consider: no arrests without a conviction, and nothing sealed, dismissed, expunged or from when you were a minor.'),
          h('button', { class: 'btn', onclick: act(() => { giveConsent(app); toast('Consent given'); }) }, 'Allow the background check'));
      break;
    case 'review':
      status = h('div', { class: 'callout warn' },
        h('p', {}, h('strong', {}, 'The check found a record. '), `Before deciding, the landlord must weigh your circumstances. You can send information that helps, like how long ago it was, programs you completed, work or rental history, or letters of reference, until ${dateText(app.reviewDue.slice(0, 10))}.`),
        app.response ? h('p', {}, h('strong', {}, 'You sent: '), app.response.text) : (() => {
          const ta = h('textarea', { rows: 3, 'aria-label': 'Information for the landlord', placeholder: 'What you’d like the landlord to know' });
          return h('div', {}, ta, h('button', { class: 'btn', style: 'margin-top:8px', onclick: act(() => { if (!ta.value.trim()) return; respond(app, ta.value); toast('Sent to the landlord'); }) }, 'Send to the landlord'));
        })());
      break;
    case 'cleared':
      status = h('p', {}, 'Background check done. Waiting for the landlord’s final decision.');
      break;
    case 'approved':
      status = h('div', { class: 'callout' },
        h('p', {}, h('strong', {}, 'Approved. '), 'Your lease is ready. It uses a standard California residential lease, and you can read every page before signing.'),
        h('button', { class: 'btn', onclick: act(() => { signLease(app, l, ctx.state.settings.commissionRate); toast('Lease signed'); }) }, 'Sign the lease (demo)'));
      break;
    case 'leased':
      status = h('div', { class: 'callout' }, h('p', {}, h('strong', {}, 'Lease signed. '), `Welcome home. Rent is ${money(l?.rent)} a month; your deposit is ${money(l?.deposit)}. You paid Lintel nothing.`));
      break;
    case 'denied':
      status = h('div', {}, h('p', {}, 'The landlord didn’t approve this application. Here is the notice they sent you:'), h('pre', { class: 'notice' }, app.notice));
      break;
    case 'withdrawn':
      status = h('p', { class: 'muted' }, 'You withdrew this application.');
      break;
  }
  const s = app.shared;
  const sharedList = [`Name: ${s.name}`, 'ID: verified', `Credit score: ${s.creditScore} (${s.bureau})`, `Monthly income: ${money(s.monthlyIncome)}, verified`, `People living there: ${s.occupants}`, `Move-in: ${dateText(s.moveIn) || 'not given'}`, `Pets: ${s.pets.cats} cat(s), ${s.pets.dogs} dog(s)`, `Smoking: ${s.smoker ? 'yes' : 'no'}`,
    ...(s.subsidy ? [`Rent subsidy: ${money(s.subsidyAmount)}/month${s.altProofOfPayment ? ', other proof of payment offered' : ''}`] : []),
    ...Object.entries(s.optional).map(([k, v]) => `${OPTIONAL_LABELS[k] || k} (you chose to share): ${v}`)];
  return h('article', { class: 'panel' },
    h('div', { class: 'step-head' }, h('h2', {}, l ? h('a', { href: `#/listing/${l.id}` }, l.title) : 'Listing removed'), h('span', { class: 'muted small' }, `Sent ${dateText(app.receivedAt.slice(0, 10))}`)),
    timeline(app), status,
    h('details', {}, h('summary', {}, 'What the landlord can see'), h('ul', {}, ...sharedList.map((t) => h('li', {}, t)))),
    ['submitted', 'conditional', 'cleared', 'review'].includes(app.status) ? h('button', { class: 'btn quiet', onclick: act(() => { withdraw(app); toast('Application withdrawn'); }) }, 'Withdraw application') : null);
}
