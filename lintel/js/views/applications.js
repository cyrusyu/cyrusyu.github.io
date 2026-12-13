// Your applications, each with the one next step that's yours to take.
import { h, icon, media, money, dateText, shortDate, sheet, field, toast, errorText, empty, stars } from '../ui.js';
import { sharedRows } from './labels.js';
import { timeline } from './appSteps.js';

export async function render(root, ctx) {
  const apps = await ctx.api.myApplications();
  const page = h('div', { class: 'page narrow' });
  root.append(page);
  page.append(h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Applications'), h('p', { class: 'muted' }, 'Where each one stands, and what happens next.'))));
  if (!apps.length) {
    page.append(empty('doc', 'No applications yet', 'Find a verified home and apply with your renter profile. One profile works for every landlord.', h('a', { class: 'btn', href: '#/' }, 'Explore homes')));
    return;
  }
  for (const a of apps) page.append(appCard(ctx, a));
}

function appCard(ctx, a) {
  const l = a.listing;
  const act = async (verb, payload, msg) => {
    try { await ctx.api.act(a.id, verb, payload); if (msg) toast(msg); ctx.rerender(); } catch (e) { toast(errorText(e)); }
  };
  let status;
  switch (a.status) {
    case 'submitted':
      status = h('p', { class: 'dense' }, a.meets?.meets ? 'Sent. You meet this landlord’s standards. Landlords decide in the order people applied.' : 'Sent. You don’t meet every standard this landlord set, so they may decline.');
      break;
    case 'conditional':
      status = a.consent ? h('p', { class: 'dense' }, 'You gave consent. The landlord is running the background check.')
        : h('div', { class: 'note' },
          h('p', {}, h('strong', {}, 'Conditional yes. '), 'The landlord would like to rent to you, pending a background check. California limits what they can consider: no arrests without a conviction, and nothing sealed, dismissed, expunged or from when you were a minor.'),
          h('button', { class: 'btn small', type: 'button', onclick: () => act('consent', null, 'Consent given') }, 'Allow the background check'));
      break;
    case 'review': {
      const ta = h('textarea', { rows: 3, maxlength: 4000, placeholder: 'What you’d like the landlord to know' });
      status = h('div', { class: 'note warn' },
        h('p', {}, h('strong', {}, 'The check found a record. '), `Before deciding, the landlord must weigh your circumstances. You can send anything that helps, like how long ago it was, programs you completed, work or rental history, or references, until ${dateText(a.reviewDue)}.`),
        a.response ? h('p', {}, h('strong', {}, 'You sent: '), a.response.text)
          : h('form', { onsubmit: (e) => { e.preventDefault(); act('respond', ta.value, 'Sent to the landlord'); } }, ta, h('button', { class: 'btn small', style: 'margin-top:8px' }, 'Send to the landlord')));
      break;
    }
    case 'cleared':
      status = h('p', { class: 'dense' }, 'Background check done. Waiting for the landlord’s decision.');
      break;
    case 'approved':
      status = h('div', { class: 'note ok' },
        h('p', {}, h('strong', {}, 'Approved. '), 'Your lease is ready. Read every page before you sign. Lintel never charges renters.'),
        h('button', { class: 'btn small', type: 'button', onclick: () => act('sign', null, 'Lease signed. Welcome home.') }, ctx.api.mode === 'demo' ? 'Sign the lease (demo)' : 'Sign the lease'));
      break;
    case 'leased':
      status = h('div', { class: 'note ok' }, h('p', {}, h('strong', {}, 'Lease signed. '), `Rent is ${money(l?.rent)} a month and your deposit is ${money(l?.deposit)}. You paid Lintel nothing.`),
        h('button', { class: 'btn quiet small', type: 'button', onclick: () => reviewSheet(ctx, a) }, 'Review your landlord'));
      break;
    case 'denied':
      status = h('div', {}, h('p', { class: 'dense' }, 'The landlord didn’t approve this application. Here’s the notice they sent:'), h('pre', { class: 'notice' }, a.notice));
      break;
    case 'withdrawn':
      status = h('p', { class: 'muted dense' }, 'You withdrew this application.');
      break;
  }
  const canWithdraw = ['submitted', 'conditional', 'cleared', 'review', 'approved'].includes(a.status);
  const hostStep = ctx.api.mode === 'demo' && l && !l.mine && ['submitted', 'conditional', 'cleared', 'review'].includes(a.status) && String(a.landlordId).startsWith('host-');
  return h('article', { class: 'app' },
    h('div', { class: 'app-head' },
      l ? h('a', { class: 'thumb', href: `#/listing/${l.id}`, 'aria-label': l.title }, media(ctx, l, l.photos?.[0])) : null,
      h('div', { style: 'flex:1; min-width:0' },
        h('h2', {}, l ? h('a', { href: `#/listing/${l.id}`, style: 'text-decoration:none' }, l.title) : 'Listing removed'),
        h('p', { class: 'muted dense' }, `${l ? `${money(l.rent)} a month in ${l.city}. ` : ''}Sent ${shortDate(a.receivedAt)}.`))),
    timeline(a),
    h('div', { style: 'margin-top:16px' }, status),
    h('details', { style: 'margin-top:12px' }, h('summary', {}, 'What the landlord can see'), h('dl', { class: 'kv' }, ...sharedRows(a.shared).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
    h('div', { class: 'row wrap', style: 'margin-top:12px; gap:8px' },
      hostStep ? h('button', { class: 'btn quiet small', type: 'button', onclick: () => act('demoHost', null, 'The demo landlord took their next step') }, 'Simulate the landlord’s next step (demo)') : null,
      canWithdraw ? h('button', { class: 'link quiet small', type: 'button', onclick: (e) => {
        const b = e.currentTarget;
        if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Tap again to withdraw'; return; }
        act('withdraw', null, 'Application withdrawn');
      } }, 'Withdraw application') : null));
}

function reviewSheet(ctx, a) {
  let n = 5;
  const starRow = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Stars' });
  const draw = () => starRow.replaceChildren(...[1, 2, 3, 4, 5].map((i) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(i === n), 'aria-pressed': String(i <= n), onclick: () => { n = i; draw(); } }, `${i}`)));
  draw();
  const body = h('textarea', { maxlength: 1000, placeholder: 'Repairs, communication, getting your deposit back…' });
  const err = h('p', { class: 'err', role: 'alert' });
  const send = h('button', { class: 'btn', type: 'button' }, 'Post review');
  const s = sheet({ title: 'Review your landlord', body: h('div', {}, h('p', { class: 'dense', style: 'margin:16px 0 8px; font-weight:500' }, 'Stars'), starRow, field('Your review', body, 'Reviews are public and show your display name.'), err), foot: [h('span'), send] });
  send.onclick = async () => {
    try { await ctx.api.addReview({ landlordId: a.landlordId, stars: n, body: body.value }); s.close(); toast('Review posted'); } catch (e) { err.textContent = errorText(e); }
  };
}

export { stars, icon };
