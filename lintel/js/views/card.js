// The listing card used on Explore, Saved, profiles and map popups.
import { h, icon, media, verifiedTag, bedsText, availableText, money } from '../ui.js';
import { PLACES } from '../data/places.js';
import { distanceMiles, commuteMinutes } from '../search.js';

export function commuteLine(l, placeId) {
  const p = PLACES.find((x) => x.id === placeId);
  if (!p) return null;
  const m = commuteMinutes(distanceMiles(p, l));
  return `${m.bike} min by bike to ${p.name}`;
}

export function card(ctx, l, { onHover, compact = false } = {}) {
  const photos = l.photos || [];
  let mediaEl;
  if (photos.length > 1 && !compact) {
    const track = h('div', { class: 'carousel' }, ...photos.map((p, i) => media(ctx, l, p, { alt: i === 0 ? l.title : '' })));
    const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, ...photos.slice(0, 5).map((_, i) => h('i', { class: i === 0 ? 'on' : '' })));
    const go = (dir) => (e) => { e.preventDefault(); e.stopPropagation(); track.scrollBy({ left: dir * track.clientWidth, behavior: 'smooth' }); };
    track.addEventListener('scroll', () => {
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      [...dots.children].forEach((d, j) => d.classList.toggle('on', j === Math.min(i, 4)));
    }, { passive: true });
    mediaEl = [track, dots,
      h('button', { class: 'carousel-nav prev', type: 'button', 'aria-label': 'Previous photo', onclick: go(-1) }, icon('left', 'sm')),
      h('button', { class: 'carousel-nav next', type: 'button', 'aria-label': 'Next photo', onclick: go(1) }, icon('right', 'sm'))];
  } else mediaEl = media(ctx, l, photos[0], { alt: l.title });

  const commute = commuteLine(l, ctx.filters?.near?.place);
  const a = h('a', { class: 'card', href: `#/listing/${l.id}`, 'data-id': l.id },
    h('div', { class: 'media' }, mediaEl, verifiedTag(l), compact ? null : ctx.heart(l.id)),
    h('div', { class: 'body' },
      h('div', { class: 't' }, h('b', {}, l.title), l.rating ? h('span', { class: 'rate', 'aria-label': `Landlord rated ${l.rating} out of 5` }, icon('star'), Number(l.rating).toFixed(1)) : null),
      h('div', { class: 'muted' }, `${bedsText(l)} in ${l.city}`),
      h('div', { class: 'muted' }, commute || availableText(l.availableFrom)),
      h('div', { class: 'price num' }, h('b', {}, money(l.rent)), ' month')));
  if (onHover) {
    a.addEventListener('mouseenter', () => onHover(l.id));
    a.addEventListener('mouseleave', () => onHover(null));
    a.addEventListener('focus', () => onHover(l.id));
  }
  return a;
}
