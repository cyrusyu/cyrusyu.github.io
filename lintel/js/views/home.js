import { h } from '../ui.js';

export function render(root, ctx) {
  const door = (href, cls, title, text, role) => h('a', { href, class: `door ${cls}`, onclick: () => { ctx.state.role = role; ctx.save(); } },
    h('div', { class: 'beam' }), h('div', { class: 'frame' }, h('h2', {}, title), h('p', {}, text)), h('span', { class: 'knob', 'aria-hidden': 'true' }));
  root.append(h('section', { class: 'home' },
    h('div', {},
      h('h1', {}, 'Rent in Palo Alto without the guesswork.'),
      h('p', { class: 'muted' }, 'Renters and landlords both prove who they are before they meet. Build one profile, apply with one tap, and know what each landlord checks before you apply.')),
    h('div', { class: 'doors' },
      door('#/search', 'renter', 'I’m looking for a place', 'Search verified homes near Caltrain, Stanford and the Research Park.', 'renter'),
      door('#/landlord', 'landlord', 'I’m renting out a place', 'Verify once, post a listing, and review applicants who have already been checked.', 'landlord')),
    h('div', { class: 'promises' },
      h('div', {}, h('h3', {}, 'Checked both ways'), h('p', { class: 'muted' }, 'Landlords verify their ID and ownership. Renters verify ID, credit and income once and reuse it for every application.')),
      h('div', {}, h('h3', {}, 'You choose what to share'), h('p', { class: 'muted' }, 'Landlords see what screening needs. Lifestyle details are yours to show or keep. We never ask about race, religion, family or anything else the law protects.')),
      h('div', {}, h('h3', {}, 'No fee for renters'), h('p', { class: 'muted' }, 'Lintel’s fee is paid by the landlord when a lease is signed. You pay for one screening report and reuse it.')))));
}
