// Applicant review for one listing: in the order received, with only the steps California allows next.
import { h, icon, money, dateText, shortDate, timeText, avatar, sheet, field, toast, errorText, empty, plural } from '../ui.js';
import { sharedRows } from './labels.js';
import { timeline } from './appSteps.js';

export async function render(root, ctx, id) {
  const l = await ctx.api.listing(id);
  if (!l || !l.mine) { ctx.go('#/host'); return; }
  const apps = await ctx.api.applicantsFor(id);
  const page = h('div', { class: 'page narrow' });
  root.append(page);
  page.append(h('a', { class: 'link quiet small', href: '#/host' }, 'Your listings'),
    h('div', { class: 'head', style: 'margin-top:12px' }, h('div', {}, h('h1', {}, l.title), h('p', { class: 'muted' }, `${money(l.rent)} a month. ${l.status === 'rented' ? 'Rented.' : 'Applicants are listed in the order they applied.'}`)),
      h('a', { class: 'btn quiet small', href: `#/listing/${l.id}` }, 'View listing')));

  if (!apps.length) {
    page.append(empty('doc', 'No applications yet', 'When renters apply, they appear here in the order they applied, with only what your standards need.', h('a', { class: 'btn plain', href: `#/listing/${l.id}` }, 'View your listing')));
    return;
  }
  page.append(h('div', { class: 'note', style: 'margin-bottom:8px' },
    h('p', {}, h('strong', {}, 'How Lintel keeps this fair. '), 'California expects applications to be considered in the order received. You can give a conditional yes to a later applicant only after deciding on earlier ones who meet your standards. Background checks come after a conditional yes and the renter’s consent.')));

  apps.forEach((a, i) => page.append(applicant(ctx, l, a, i + 1)));
}

function applicant(ctx, l, a, pos) {
  const s = a.shared;
  const act = async (verb, payload, done) => {
    try { const r = await ctx.api.act(a.id, verb, payload); if (done) toast(typeof done === 'function' ? done(r) : done); ctx.rerender(); }
    catch (e) { toast(errorText(e)); }
  };
  const actions = h('div', { class: 'row wrap', style: 'margin-top:16px; gap:8px' });
  const notes = [];
  const demo = ctx.api.mode === 'demo';

  switch (a.status) {
    case 'submitted':
      actions.append(h('button', { class: 'btn small', type: 'button', onclick: () => act('conditional', null, 'Conditional yes sent') }, 'Give a conditional yes'),
        h('button', { class: 'btn quiet small', type: 'button', onclick: () => declineSheet(ctx, a) }, 'Decline'));
      break;
    case 'conditional':
      if (!a.consent) notes.push(h('p', { class: 'muted dense' }, 'Waiting for the renter to consent to a background check.'));
      actions.append(h('button', { class: 'btn small', type: 'button', disabled: !a.consent, onclick: () => act('check', null, (r) => (r === 'review' ? 'Check done. A record needs your assessment.' : 'Check done. Nothing to consider.')) }, 'Run background check'),
        h('button', { class: 'btn quiet small', type: 'button', onclick: () => act('approve', null, 'Approved. The renter can sign the lease.') }, 'Approve without a check'),
        h('button', { class: 'btn quiet small', type: 'button', onclick: () => declineSheet(ctx, a) }, 'Decline'));
      break;
    case 'cleared':
      notes.push(h('div', { class: 'note ok' }, h('p', {}, h('strong', {}, 'Background check: nothing to consider. '), a.excludedCount ? `${plural(a.excludedCount, 'record')} the law doesn’t let you consider ${a.excludedCount === 1 ? 'was' : 'were'} removed before you saw anything.` : 'No records found.')));
      actions.append(h('button', { class: 'btn small', type: 'button', onclick: () => act('approve', null, 'Approved. The renter can sign the lease.') }, 'Approve'),
        h('button', { class: 'btn quiet small', type: 'button', onclick: () => declineSheet(ctx, a) }, 'Decline'));
      break;
    case 'review': notes.push(reviewPanel(ctx, a, act, demo)); break;
    case 'approved':
      notes.push(h('p', { class: 'muted dense' }, 'Approved. Waiting for the renter to sign the lease.'));
      if (demo && !a.mine && a.renterId !== ctx.me?.id) actions.append(h('button', { class: 'btn quiet small', type: 'button', onclick: () => act('signAsDemoRenter', null, 'Lease signed') }, 'Sign as the demo renter'));
      break;
    case 'leased':
      notes.push(h('div', { class: 'note ok' }, h('p', {}, h('strong', {}, 'Lease signed. '), `Lintel’s fee is ${money(a.commission?.amount)} (${Math.round((a.commission?.rate || 0) * 100)}% of the first month), billed to you.`)));
      break;
    case 'denied':
      notes.push(h('details', {}, h('summary', {}, 'Notice sent to the renter'), h('pre', { class: 'notice' }, a.notice)));
      break;
    case 'withdrawn':
      notes.push(h('p', { class: 'muted dense' }, 'The renter withdrew this application.'));
      break;
  }

  return h('article', { class: 'app' },
    h('div', { class: 'app-head' }, h('span', { class: 'pos', 'aria-label': `Applied ${pos}${['st', 'nd', 'rd'][pos - 1] || 'th'}` }, pos),
      h('div', { class: 'grow', style: 'flex:1; min-width:0' },
        h('div', { class: 'spread' }, h('h2', {}, s.name), a.meets?.meets ? h('span', { class: 'tag ok' }, icon('check'), 'Meets your standards') : h('span', { class: 'tag warn' }, 'Doesn’t meet every standard')),
        h('p', { class: 'muted dense' }, `Applied ${shortDate(a.receivedAt)} at ${timeText(a.receivedAt)}`))),
    !a.meets?.meets ? h('ul', { class: 'dense', style: 'margin:12px 0 0; color:var(--warn)' }, ...a.meets.reasons.map((r) => h('li', {}, r))) : null,
    timeline(a),
    h('dl', { class: 'kv' }, ...sharedRows(s, { viewer: 'landlord' }).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
    ...notes, actions);
}

function reviewPanel(ctx, a, act, demo) {
  const ready = a.assessment && ['nature', 'timeSince', 'rehabilitation', 'relevance'].every((k) => String(a.assessment[k] || '').trim());
  const windowOver = new Date() >= new Date(a.reviewDue);
  const canDecide = ready && (a.response || windowOver);
  const f = {};
  const ta = (k, label, hint) => { f[k] = h('textarea', { rows: 2, maxlength: 1000 }, a.assessment?.[k] || ''); return field(label, f[k], hint); };
  return h('div', { class: 'note warn', style: 'margin-top:16px' },
    h('p', {}, h('strong', {}, 'The check found a record you may consider. '), a.records.map((r) => `${r.offense} (${r.year})`).join(', '), '.'),
    a.excludedCount ? h('p', {}, `${plural(a.excludedCount, 'other record')} the law doesn’t let you consider ${a.excludedCount === 1 ? 'was' : 'were'} removed.`) : null,
    h('p', {}, 'Before deciding, California requires an individualized assessment, and the renter gets a chance to respond. ', a.response ? h('b', {}, 'The renter responded.') : `They have until ${dateText(a.reviewDue)}.`),
    a.response ? h('blockquote', { style: 'margin:8px 0; padding-left:12px; border-left:3px solid var(--line)' }, a.response.text) : null,
    h('form', { onsubmit: (e) => { e.preventDefault(); act('assess', Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), 'Assessment saved'); } },
      ta('nature', 'Nature and severity of the offense'),
      ta('timeSince', 'Time since the offense'),
      ta('rehabilitation', 'Evidence of rehabilitation', 'Programs completed, work and rental history, references, anything the renter sent.'),
      ta('relevance', 'How it relates to being a safe, reliable tenant', 'If you decline, this goes in the notice the renter receives.'),
      h('button', { class: 'btn quiet small', style: 'margin-top:12px' }, ready ? 'Update assessment' : 'Save assessment')),
    h('div', { class: 'row wrap', style: 'gap:8px; margin-top:12px' },
      h('button', { class: 'btn small', type: 'button', onclick: () => act('approve', null, 'Approved. The renter can sign the lease.') }, 'Approve'),
      h('button', { class: 'btn quiet small', type: 'button', disabled: !canDecide, title: canDecide ? '' : 'Finish the assessment and wait for a response or the end of the window', onclick: () => declineSheet(ctx, a) }, 'Decline'),
      demo && !a.response && !windowOver ? h('button', { class: 'btn quiet small', type: 'button', onclick: () => act('skipWindow', null, 'Skipped ahead to the end of the response window') }, 'Skip ahead 7 days (demo)') : null),
    !canDecide ? h('p', { class: 'small' }, 'You can approve now. To decline, finish the assessment and wait for the renter’s response or the end of the window.') : null);
}

async function declineSheet(ctx, a) {
  let reasons;
  try { reasons = await ctx.api.act(a.id, 'reasons'); } catch (e) { toast(errorText(e)); return; }
  if (!reasons.length) {
    sheet({ title: 'Decline', body: h('div', { class: 'note', style: 'margin-top:16px' }, h('p', {}, h('strong', {}, `${a.shared.name} meets every standard you published. `), 'On Lintel you can decline only for a published standard they don’t meet, an assessed record, or because the home went to someone who applied earlier. Give a conditional yes, or wait until you sign a lease with an earlier applicant.')) });
    return;
  }
  const picks = new Set();
  const send = h('button', { class: 'btn', type: 'button', disabled: true }, 'Decline and send notice');
  const s = sheet({
    title: `Decline ${a.shared.name}`,
    body: h('div', {},
      h('p', { class: 'muted', style: 'margin-top:16px' }, 'Choose the reasons. The renter receives them in a written notice with the screening bureau’s contact details and their rights under the Fair Credit Reporting Act.'),
      h('div', { style: 'margin-top:8px' }, ...reasons.map((r) => h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => { e.target.checked ? picks.add(r) : picks.delete(r); send.disabled = !picks.size; } }), h('span', {}, r))))),
    foot: [h('span'), send],
  });
  send.onclick = async () => {
    try { await ctx.api.act(a.id, 'deny', [...picks]); s.close(); toast('Declined. The notice was sent.'); ctx.rerender(); } catch (e) { toast(errorText(e)); }
  };
}
