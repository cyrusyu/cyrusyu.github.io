// Profiles. #/u/:id is the public page anyone can see; #/profile edits your own.
import { h, icon, avatar, stars, field, toast, errorText, empty, dateText, plural } from '../ui.js';
import { resizeImage } from '../api/photos.js';
import { card } from './card.js';

export async function render(root, ctx, id) {
  if (!id) return editOwn(root, ctx);
  const p = await ctx.api.publicProfile(id);
  if (!p) { root.append(h('div', { class: 'page narrow' }, empty('user', 'Profile not found', 'This person may have deleted their account.', h('a', { class: 'btn', href: '#/' }, 'Explore homes')))); return; }
  const [all, reviews, src] = await Promise.all([ctx.api.search(), ctx.api.reviewsFor(id), p.avatarUrl ? ctx.api.photoSrc(p.avatarUrl) : '']);
  const theirs = all.filter((l) => l.ownerId === id);
  const avg = reviews.length ? reviews.reduce((a, r) => a + r.stars, 0) / reviews.length : 0;
  const mine = ctx.session && ctx.me?.id === id;

  const page = h('div', { class: 'page medium' });
  root.append(page);
  const left = h('aside', {},
    h('div', { class: 'prof-card' }, avatar(p, 'xl', src), h('h1', {}, p.displayName || 'Lintel member'),
      h('p', { class: 'muted dense' }, [theirs.length ? 'Landlord' : 'Member', p.city].filter(Boolean).join(' in ')),
      reviews.length ? h('p', { class: 'dense', style: 'margin-top:12px' }, h('b', {}, avg.toFixed(1)), ` from ${plural(reviews.length, 'review')}`) : null),
    h('div', { class: 'badges' },
      p.identityVerified ? h('div', {}, icon('shield'), 'Identity verified') : h('div', { class: 'muted' }, icon('user'), 'Identity not verified yet'),
      p.ownerVerified ? h('div', {}, icon('key'), 'Ownership or authority to rent verified') : null,
      p.createdAt ? h('div', { class: 'muted' }, icon('calendar'), `On Lintel since ${dateText(p.createdAt, { month: 'long', year: 'numeric' })}`) : null),
    mine ? h('a', { class: 'btn quiet block', style: 'margin-top:24px', href: '#/profile' }, 'Edit profile') : null,
    !mine && ctx.session ? h('button', { class: 'link quiet small', style: 'margin-top:24px', type: 'button', onclick: () => reportUser(ctx, p) }, 'Report this profile') : null);

  const right = h('div', {},
    h('h2', { style: 'font-size:28px' }, `About ${p.displayName?.split(' ')[0] || 'them'}`),
    h('p', { style: 'margin-top:12px; white-space:pre-line', class: p.about ? '' : 'muted' }, p.about || 'Nothing here yet.'));
  if (theirs.length) right.append(h('hr', { class: 'sep' }), h('h2', {}, `${p.displayName?.split(' ')[0] || 'Their'}’s listings`), h('div', { class: 'grid', style: 'margin-top:20px' }, ...theirs.map((l) => card(ctx, l))));
  if (reviews.length || theirs.length) {
    right.append(h('hr', { class: 'sep' }), h('h2', {}, reviews.length ? plural(reviews.length, 'review') + ' from renters' : 'Reviews'));
    if (!reviews.length) right.append(h('p', { class: 'muted', style: 'margin-top:8px' }, 'No reviews yet. Only renters who signed a lease through Lintel can leave one.'));
    for (const r of reviews) right.append(h('div', { class: 'review' },
      h('div', { class: 'who' }, avatar(r.author), h('div', {}, h('b', { class: 'dense' }, r.author?.displayName || 'Renter'), h('div', { class: 'row small muted' }, stars(r.stars), dateText(r.createdAt, { month: 'long', year: 'numeric' })))),
      h('p', { class: 'dense' }, r.body)));
  }
  page.append(h('div', { class: 'prof' }, left, right));
}

async function editOwn(root, ctx) {
  const me = await ctx.api.myProfile();
  const page = h('div', { class: 'page narrow' });
  root.append(page);
  const src = me.avatarUrl ? await ctx.api.photoSrc(me.avatarUrl) : '';
  const av = h('div', {}, avatar(me, 'xl', src));
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'sr', id: 'avatar-file', onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const small = await resizeImage(f, 512, 0.88);
      await ctx.api.uploadAvatar(small);
      await ctx.refresh(); toast('Photo updated'); ctx.rerender();
    } catch (ex) { toast(errorText(ex)); }
  } });
  const name = h('input', { value: me.displayName, maxlength: 60, autocomplete: 'nickname' });
  const city = h('input', { value: me.city, maxlength: 60 });
  const about = h('textarea', { maxlength: 1000 }, me.about);
  const err = h('p', { class: 'err', role: 'alert' });

  page.append(
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Your profile'), h('p', { class: 'muted' }, 'This is what landlords and renters see. Your renter profile and checks are separate and private.')),
      h('a', { class: 'btn quiet small', href: `#/u/${me.id}` }, 'View public profile')),
    h('div', { class: 'row', style: 'gap:24px; margin:8px 0 8px' }, av, h('div', {}, h('label', { class: 'btn plain small', for: 'avatar-file', tabindex: 0, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } }, icon('camera', 'sm'), me.avatarUrl ? 'Change photo' : 'Add a photo'), file,
      h('p', { class: 'small muted', style: 'margin-top:8px' }, 'A clear photo of your face helps people trust you. JPEG, PNG or WebP.'))),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      try { await ctx.api.updateProfile({ displayName: name.value, city: city.value, about: about.value }); await ctx.refresh(); toast('Profile saved'); ctx.rerender(); }
      catch (ex) { err.textContent = errorText(ex); }
    } },
    field('Name people see', name, 'Your first name and last initial is enough.'),
    field('Where you live', city),
    field('About you', about, 'What you do, how you live, what you’re looking for. Don’t include anything you wouldn’t want public.'),
    err, h('button', { class: 'btn', style: 'margin-top:24px' }, 'Save profile')),

    h('div', { class: 'group-title' }, h('h2', {}, 'Your account')),
    h('div', { class: 'group' },
      h('a', { class: 'item', href: '#/renter' }, icon('doc'), h('div', { class: 'grow' }, h('div', {}, 'Renter profile and checks'), h('div', { class: 'muted' }, 'ID, credit, income and what you share')), icon('right', 'sm')),
      h('a', { class: 'item', href: '#/applications' }, icon('doc'), h('div', { class: 'grow' }, h('div', {}, 'Applications')), icon('right', 'sm')),
      h('a', { class: 'item', href: '#/host' }, icon('key'), h('div', { class: 'grow' }, h('div', {}, 'Your listings'), h('div', { class: 'muted' }, ctx.hostCount ? plural(ctx.hostCount, 'listing') : 'Rent out a place')), icon('right', 'sm')),
      h('a', { class: 'item', href: '#/saved' }, icon('heart'), h('div', { class: 'grow' }, h('div', {}, 'Saved homes and searches')), icon('right', 'sm')),
      h('a', { class: 'item', href: '#/legal' }, icon('scale'), h('div', { class: 'grow' }, h('div', {}, 'Fair housing and the law')), icon('right', 'sm')),
      h('button', { class: 'item', style: 'width:100%; border-left:0; border-right:0; border-bottom:0; background:none; cursor:pointer; text-align:left; font-size:inherit', type: 'button', onclick: async () => {
        await ctx.api.signOut(); await ctx.refresh(); toast(ctx.api.mode === 'demo' ? 'Logged out. Demo data in this browser was cleared.' : 'Logged out'); ctx.go('#/');
      } }, icon('left'), h('div', { class: 'grow' }, h('div', {}, 'Log out'), ctx.api.mode === 'demo' ? h('div', { class: 'muted' }, 'In demo mode this also deletes everything stored in this browser.') : null))));
}

function reportUser(ctx, p) {
  import('./listing.js').then(({ reportSheet }) => reportSheet(ctx, { id: p.id, verified: true, title: p.displayName }, 'profile'));
}
