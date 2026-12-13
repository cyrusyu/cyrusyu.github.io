// Your listings: drafts, live and rented homes, and what it takes to publish.
import { h, icon, media, money, toast, errorText, empty, plural, shortDate } from '../ui.js';
import { DEFAULT_COMMISSION_RATE } from '../rules/money.js';

const STATUS = { draft: ['', 'Draft'], published: ['ok', 'Live'], rented: ['', 'Rented'], archived: ['', 'Archived'] };

export async function verifyRows(ctx, onDone) {
  const v = await ctx.api.verifications();
  const row = (kind, title, what, action) => {
    const done = v[kind]?.status === 'verified';
    const btn = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      btn.disabled = true;
      try { const r = await ctx.api.verify(kind); if (r.redirect) { location.href = r.redirect; return; } await ctx.refresh(); toast(`${title}: verified${ctx.api.mode === 'demo' ? ' (demo)' : ''}`); onDone(); }
      catch (e) { toast(errorText(e)); btn.disabled = false; }
    } }, action);
    return h('div', { class: 'item' }, h('span', { style: `color:${done ? 'var(--ok)' : 'var(--ink-2)'}` }, icon(done ? 'shield' : kind === 'ownership' ? 'key' : 'user')),
      h('div', { class: 'grow' }, h('div', {}, title), h('div', { class: 'muted' }, what)), done ? h('span', { class: 'tag ok' }, icon('check'), 'Verified') : btn);
  };
  return h('div', { class: 'group' },
    row('identity', 'Your ID', 'A photo ID and a selfie, checked by an identity provider.', 'Verify ID'),
    row('ownership', 'Ownership or authority to rent', 'A deed, property tax bill or management agreement, matched to county records.', 'Verify ownership'));
}

export async function render(root, ctx) {
  const mine = await ctx.api.myListings();
  const me = await ctx.api.myProfile();
  const page = h('div', { class: 'page narrow' });
  root.append(page);
  page.append(h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Your listings'), h('p', { class: 'muted' }, 'Create a listing, review applicants in the order they apply, and sign a lease.')),
    h('a', { class: 'btn', href: '#/host/new' }, icon('plus', 'sm'), 'Create a listing')));

  if (!me.ownerVerified) {
    page.append(h('div', { class: 'group-title' }, h('h2', {}, 'Verify to publish')),
      h('p', { class: 'muted dense', style: 'margin:-4px 0 12px' }, 'Renters only see listings from verified landlords. You can write a draft first.'),
      await verifyRows(ctx, () => ctx.rerender()));
  }

  if (!mine.length) {
    page.append(empty('key', 'No listings yet', 'Answer a few questions about your place. It takes about ten minutes, and drafts save as you go.', h('a', { class: 'btn', href: '#/host/new' }, 'Create a listing')));
    return;
  }

  page.append(h('div', { class: 'group-title' }, h('h2', {}, plural(mine.length, 'listing'))));
  const group = h('div', { class: 'group' });
  for (const l of mine) {
    const [cls, label] = STATUS[l.status] || ['', l.status];
    const acts = h('div', { class: 'row wrap', style: 'margin-top:10px; gap:8px' });
    const act = (text, fn, c = 'btn quiet small') => h('button', { class: c, type: 'button', onclick: async (e) => { e.preventDefault(); try { await fn(); } catch (ex) { toast(errorText(ex)); } } }, text);
    if (l.status !== 'draft') acts.append(h('a', { class: 'btn small', href: `#/host/listing/${l.id}` }, l.openCount ? `Review ${plural(l.openCount, 'applicant')}` : 'Applicants'));
    if (l.status !== 'rented') acts.append(h('a', { class: 'btn quiet small', href: `#/host/edit/${l.id}` }, l.status === 'draft' ? 'Continue editing' : 'Edit'));
    if (l.status === 'published' && !l.sample) acts.append(act('Take down', async () => { await ctx.api.unpublish(l.id); toast('Taken down. It’s a draft again.'); ctx.rerender(); }));
    if (l.status === 'draft' && !l.applicantCount) {
      const del = act('Delete', async () => {
        if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Tap again to delete'; del.classList.add('plain'); return; }
        await ctx.api.deleteListing(l.id); await ctx.refresh(); toast('Draft deleted'); ctx.rerender();
      });
      acts.append(del);
    }
    group.append(h('div', { class: 'item start' },
      h('a', { class: 'thumb', href: l.status === 'draft' ? `#/host/edit/${l.id}` : `#/listing/${l.id}`, 'aria-label': l.title || 'Untitled draft' }, media(ctx, l, l.photos?.[0])),
      h('div', { class: 'grow' },
        h('div', { class: 'row wrap', style: 'gap:8px' }, h('b', {}, l.title || 'Untitled draft'), h('span', { class: `tag ${cls}` }, label), l.sample ? h('span', { class: 'tag' }, 'Sample') : null),
        h('div', { class: 'muted dense' }, [l.address || 'No address yet', l.rent ? `${money(l.rent)} a month` : null].filter(Boolean).join(', ')),
        h('div', { class: 'muted dense' }, l.status === 'draft' ? 'Not visible to renters' : l.applicantCount ? `${plural(l.applicantCount, 'application')}, ${l.openCount} open` : `No applications yet${l.postedAt ? `. Live since ${shortDate(l.postedAt)}` : ''}`),
        acts)));
  }
  page.append(group,
    h('div', { class: 'note', style: 'margin-top:24px' }, h('p', {}, h('strong', {}, 'Lintel’s fee. '), `${Math.round(DEFAULT_COMMISSION_RATE * 100)}% of the first month’s rent, billed to you only when a lease is signed through Lintel. Renters pay Lintel nothing, and you never pay to list.`)));
}
