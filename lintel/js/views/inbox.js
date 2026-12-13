// Messages: conversations on the left, the open one on the right (one at a time on phones).
// Landlord messages are checked for questions about protected traits before they're sent.
import { h, icon, avatar, media, empty, toast, errorText, timeText, shortDate } from '../ui.js';
import { checkMessageText } from '../rules/messages.js';

let poll = null;

export async function render(root, ctx, threadId) {
  clearInterval(poll);
  const threads = await ctx.api.threads();
  const open = threads.find((t) => t.id === threadId) || null;
  const wrap = h('div', { class: `inbox${open ? ' open' : ''}` });
  root.append(wrap);

  const list = h('div', { class: 'threads' }, h('h1', {}, 'Messages'));
  if (!threads.length) list.append(h('p', { class: 'muted dense', style: 'padding:0 24px' }, 'Message a landlord from any listing. Conversations show up here.'));
  for (const t of threads) {
    const src = t.other?.avatarUrl ? await ctx.api.photoSrc(t.other.avatarUrl) : '';
    list.append(h('a', { class: 'thread', href: `#/inbox/${t.id}`, 'aria-current': String(t.id === threadId) },
      avatar(t.other, 'lg', src),
      h('div', { class: 'grow' },
        h('div', { class: 'spread' }, h('b', { class: 'dense' }, t.other?.displayName || 'Lintel member'), h('span', { class: 'small muted' }, t.last ? shortDate(t.last.createdAt) : '')),
        h('div', { class: 'small muted' }, `${t.role === 'landlord' ? 'Applicant for' : 'About'} ${t.listing?.title || 'a listing'}`),
        h('div', { class: 'snip' }, t.last ? `${t.last.mine ? 'You: ' : ''}${t.last.body}` : ''))));
  }
  wrap.append(list);

  const convo = h('section', { class: 'convo', 'aria-label': 'Conversation' });
  wrap.append(convo);
  if (!open) {
    convo.append(empty('chat', threads.length ? 'Pick a conversation' : 'No messages yet', threads.length ? 'Choose one on the left to read and reply.' : 'When you message a landlord, or a renter messages you, it shows up here.', threads.length ? null : h('a', { class: 'btn plain', href: '#/' }, 'Explore homes')));
    return;
  }

  const src = open.other?.avatarUrl ? await ctx.api.photoSrc(open.other.avatarUrl) : '';
  convo.append(h('div', { class: 'convo-head' },
    h('a', { class: 'iconbtn', href: '#/inbox', 'aria-label': 'All messages' }, icon('left')),
    avatar(open.other, '', src),
    h('div', { style: 'flex:1; min-width:0' }, h('a', { href: open.other ? `#/u/${open.other.id}` : '#/inbox', style: 'text-decoration:none' }, h('b', { class: 'dense' }, open.other?.displayName || 'Lintel member')),
      h('div', { class: 'small muted' }, open.listing ? h('a', { href: `#/listing/${open.listing.id}` }, open.listing.title) : '')),
    open.listing ? h('a', { class: 'thumb', style: 'width:64px', href: `#/listing/${open.listing.id}`, 'aria-label': open.listing.title }, media(ctx, open.listing, open.listing.photos?.[0])) : null));

  const msgsEl = h('div', { class: 'msgs', role: 'log', 'aria-live': 'polite' });
  convo.append(msgsEl);
  const drawMsgs = async () => {
    const msgs = await ctx.api.messages(open.id);
    const atBottom = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 40;
    let lastDay = '';
    msgsEl.replaceChildren();
    for (const m of msgs) {
      const day = shortDate(m.createdAt);
      if (day !== lastDay) { msgsEl.append(h('div', { class: 'msg-time' }, day)); lastDay = day; }
      msgsEl.append(h('div', { class: `msg${m.mine ? ' mine' : ''}`, title: timeText(m.createdAt) }, m.body));
    }
    if (atBottom || !msgsEl.dataset.ready) { msgsEl.scrollTop = msgsEl.scrollHeight; msgsEl.dataset.ready = '1'; }
  };
  await drawMsgs();

  const warn = h('div', { 'aria-live': 'polite' });
  const ta = h('textarea', { rows: 1, maxlength: 2000, placeholder: 'Write a message', 'aria-label': 'Message' });
  const send = h('button', { class: 'send', 'aria-label': 'Send', disabled: true }, icon('send', 'sm'));
  const asLandlord = open.role === 'landlord';
  ta.addEventListener('input', () => {
    ta.style.height = 'auto'; ta.style.height = `${Math.min(160, ta.scrollHeight)}px`;
    const f = asLandlord ? checkMessageText(ta.value) : [];
    warn.replaceChildren(...f.map((x) => h('div', { class: 'finding', style: 'margin:0 0 8px' }, h('b', {}, `“${x.phrase}”`), ` asks about ${x.trait}. ${x.why}`)));
    send.disabled = !ta.value.trim() || f.length > 0;
  });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !send.disabled) { e.preventDefault(); form.requestSubmit(); } });
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    send.disabled = true;
    try { await ctx.api.send({ threadId: open.id, body: ta.value }); ta.value = ''; ta.style.height = 'auto'; await drawMsgs(); msgsEl.scrollTop = msgsEl.scrollHeight; }
    catch (ex) { toast(errorText(ex)); }
    send.disabled = !ta.value.trim();
  } }, ta, send);
  convo.append(h('div', { class: 'composer' }, warn, form,
    asLandlord ? h('p', { class: 'small muted', style: 'margin-top:8px' }, 'Ask only about what your published standards cover: income, move-in, household size, pets and smoking.') : null));

  if (ctx.api.mode === 'live') {
    poll = setInterval(() => { if (!document.hidden && location.hash === `#/inbox/${open.id}`) drawMsgs().catch(() => {}); else if (!location.hash.startsWith('#/inbox')) clearInterval(poll); }, 15000);
  }
}
