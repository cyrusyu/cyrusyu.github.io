// Small DOM helpers, the icon set and the listing illustrations shared by every view.
import { esc } from './escape.js';

export function h(tag, attrs = {}, ...kids) {
  const svgTags = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'g']);
  const el = svgTags.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'html') el.innerHTML = v; // only ever given trusted, generated SVG
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const money = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const dateText = (iso, opts = { month: 'short', day: 'numeric', year: 'numeric' }) =>
  (iso ? new Date(String(iso).length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-US', opts) : '');
export const shortDate = (iso) => dateText(iso, { month: 'short', day: 'numeric' });
export const timeText = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const bedsText = (l) => (l.type === 'room' ? 'Private room' : l.beds === 0 ? 'Studio' : `${l.beds} bedroom${l.beds === 1 ? '' : 's'}`);
export const bathsText = (b) => `${b} bath${Number(b) === 1 ? '' : 's'}`;
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function availableText(iso) {
  if (!iso) return 'Available now';
  return new Date(`${iso}T12:00:00`) <= new Date() ? 'Available now' : `Available ${shortDate(iso)}`;
}

// ---- icons: one 1.75px line set, drawn on a 24px grid
const P = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  map: '<path d="M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z"/><path d="M9 4.5v13M15 6.5v13"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r=".8"/><circle cx="4" cy="12" r=".8"/><circle cx="4" cy="18" r=".8"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  home: '<path d="M4 10.5L12 4l8 6.5V20h-5v-6H9v6H4z"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4.2-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/>',
  chat: '<path d="M4.5 5.5h15v10h-9l-4.5 3.5v-3.5H4.5z"/>',
  doc: '<path d="M6.5 3.5h7.5l4 4v13h-11.5z"/><path d="M13.5 3.5v4.5h4.5M9.5 12.5h5M9.5 16h5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12.2L19.5 4M16.5 7l2 2M14 9.5l1.8 1.8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  shield: '<path d="M12 3.5l7 2.5v5.5c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z"/><path d="M8.8 12l2.3 2.3 4.2-4.6"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  star: '<path d="M12 3.8l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6L12 16.4l-5.1 2.8 1.1-5.6-4.2-3.9 5.7-.7z"/>',
  train: '<rect x="6" y="3.5" width="12" height="13" rx="3"/><path d="M6 10.5h12M9 20.5l1.5-4M15 20.5l-1.5-4"/><circle cx="9.5" cy="13.5" r=".6"/><circle cx="14.5" cy="13.5" r=".6"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l2.5 7H6M13.5 6.5h2.5"/>',
  paw: '<circle cx="7" cy="9.5" r="1.6"/><circle cx="10.5" cy="6.2" r="1.6"/><circle cx="14.5" cy="6.2" r="1.6"/><circle cx="17.5" cy="9.5" r="1.6"/><path d="M12 11.5c-3 0-5.5 3.8-5.5 6 0 1.6 1.4 2.3 2.8 2l2.7-.6 2.7.6c1.4.3 2.8-.4 2.8-2 0-2.2-2.5-6-5.5-6z"/>',
  bolt: '<path d="M13 3.5L5.5 13.5h6l-1 7 7.5-10h-6z"/>',
  sofa: '<path d="M5 11V8.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2V11"/><path d="M3.5 12a1.5 1.5 0 0 1 3 0v2h11v-2a1.5 1.5 0 0 1 3 0v5h-17zM6 17v2M18 17v2"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  door: '<path d="M6.5 20.5v-17h11v17M4 20.5h16"/><circle cx="14.5" cy="12.5" r=".7"/>',
  room: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 14h17M8 14v-3h8v3"/>',
  building: '<path d="M5 20.5V5.5l7-2.5 7 2.5v15M3.5 20.5h17"/><path d="M9 8.5h1M14 8.5h1M9 12h1M14 12h1M9 15.5h1M14 15.5h1"/>',
  short: '<circle cx="12" cy="12.5" r="7.5"/><path d="M12 8.5v4l2.5 2.5M9.5 3h5"/>',
  washer: '<rect x="4.5" y="3.5" width="15" height="17" rx="2"/><circle cx="12" cy="13" r="4.2"/><path d="M7.5 6.8h.01M10 6.8h.01"/>',
  car: '<path d="M5 16.5v-4l1.8-4.5h10.4l1.8 4.5v4zM5 16.5V19M19 16.5V19M5 12.5h14"/><circle cx="8.5" cy="14.5" r=".7"/><circle cx="15.5" cy="14.5" r=".7"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5L12 6.5l2.5-2M9.5 19.5l2.5-2 2.5 2"/>',
  dish: '<rect x="4.5" y="3.5" width="15" height="17" rx="2"/><path d="M4.5 8h15M7.5 5.8h.01M10 5.8h.01"/><rect x="7.5" y="11" width="9" height="6.5" rx="1"/>',
  drop: '<path d="M12 3.5c3 4 6 7.3 6 10.5a6 6 0 0 1-12 0c0-3.2 3-6.5 6-10.5z"/>',
  access: '<circle cx="12" cy="4.8" r="1.6"/><path d="M6 8.5l6 1.3 6-1.3M12 9.8v4.5l-3.5 6.2M12 14.3l3.5 6.2"/>',
  smoke: '<path d="M3.5 15.5h13v3.5h-13zM19 15.5v3.5M21 15.5v3.5M18.5 12c0-2-2-2-2-4"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.8-3.3 3-5 5.5-5s4.7 1.7 5.5 5"/><circle cx="16.5" cy="9" r="2.6"/><path d="M15.5 14.6c2.4-.2 4.3 1.4 5 4.4"/>',
  money: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  left: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  right: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  camera: '<path d="M4 8.5h3.5L9 6h6l1.5 2.5H20v11H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
  trash: '<path d="M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  ext: '<path d="M13.5 4.5h6v6M19.5 4.5L11 13M18 14v5.5H4.5V6H10"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  scale: '<path d="M12 4v16M5 20h14M5 8h14M7.5 8l-3 6.5a3 3 0 0 0 6 0zM16.5 8l-3 6.5a3 3 0 0 0 6 0z"/>',
  flag: '<path d="M5.5 20.5v-16M5.5 4.5h11l-2 4 2 4h-11"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  tree: '<path d="M12 3l4 5.5h-2l4.5 5.5h-2.5l4 5H4l4-5H5.5L10 8.5H8z"/><path d="M12 19v2.5"/>',
};
export function icon(name, cls = '') {
  return h('span', { class: 'iconwrap', 'aria-hidden': 'true', style: 'display:contents', html: `<svg class="ico ${cls}" viewBox="0 0 24 24">${P[name] || ''}</svg>` });
}
export const iconSvg = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;

export function stars(n) {
  const s = '<path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z"/>';
  return h('span', { class: 'stars', 'aria-label': `${n} out of 5 stars`, html: [1, 2, 3, 4, 5].map((i) => `<svg viewBox="0 0 24 24" class="${i <= n ? '' : 'off'}">${s}</svg>`).join('') });
}

export function verifiedTag(l) {
  if (l.verified) return h('span', { class: 'tag ok chip-on' }, icon('check'), 'Verified');
  const from = l.source === 'facebook' ? 'Facebook' : l.source === 'craigslist' ? 'Craigslist' : 'another site';
  return h('span', { class: 'tag warn chip-on' }, `Unverified, from ${from}`);
}

export function avatar(profile, size = '', src = '') {
  const name = profile?.displayName || '?';
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  const el = h('span', { class: `avatar ${size}`, 'aria-hidden': 'true' }, initial);
  if (src) { const img = h('img', { alt: '', src }); img.onerror = () => img.remove(); el.replaceChildren(img); }
  return el;
}

// ---- illustrations: every sample home is drawn from its own details, with a redwood beside it.
function hash(s) { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) | 0; return Math.abs(x); }

export function facade(l, { wide = false } = {}) {
  const ok = Array.isArray(l.palette) && l.palette.every((c) => /^#[0-9a-f]{6}$/i.test(c));
  const [sky, body] = ok ? l.palette : ['#dfe6ec', '#6b7c8c'];
  const W = 400, H = 380, ground = 300;
  const ghost = !l.verified;
  const ink = ghost ? '#9aa1a8' : '#24302a';
  const words = `${l.title} ${l.description || ''}`.toLowerCase();
  const kind = l.style
    || (/eichler|ranch|single-story|meadows/.test(words) ? 'eichler'
      : /cottage|house|bungalow|duplex|garden|professorville|townhouse/.test(words) || l.type === 'room' ? 'craftsman'
        : /apartment|studio|building|complex|elevator|shops|modern|downtown|midtown/.test(words) ? 'block'
          : ['craftsman', 'block', 'eichler'][hash(l.id) % 3]);
  const dash = ghost ? 'stroke-dasharray="5 5"' : '';
  const fill = (c) => (ghost ? 'none' : c);
  const stroke = ghost ? `stroke="${ink}" stroke-width="1.5" ${dash}` : '';
  const windowFill = ghost ? 'none' : '#f6f4ee';
  const lit = '#ffd27a';
  let house = '';

  if (kind === 'eichler') {
    // mid-century post-and-beam: low gable, a wall of glass, carport
    const x = 70, w = 250, top = 196;
    house += `<path d="M${x - 18} ${top + 6} L${x + w / 2} ${top - 26} L${x + w + 18} ${top + 6}" fill="none" stroke="${ink}" stroke-width="7" stroke-linejoin="round" ${dash}/>`;
    house += `<path d="M${x} ${top + 2} L${x + w / 2} ${top - 20} L${x + w} ${top + 2} V${ground} H${x} Z" fill="${fill(body)}" ${stroke}/>`;
    for (let i = 0; i < 5; i++) house += `<rect x="${x + 70 + i * 30}" y="${top + 4}" width="24" height="${ground - top - 4}" fill="${i === 2 && l.type === 'room' ? lit : windowFill}" opacity=".92" ${ghost ? stroke : ''}/>`;
    house += `<rect x="${x + 14}" y="${top + 30}" width="40" height="${ground - top - 30}" fill="${fill(ink)}" opacity=".85" ${ghost ? stroke : ''}/>`;
  } else if (kind === 'block') {
    // small apartment building: flat roof, stacked windows
    const x = 96, w = 210, floors = 3, fh = 54, top = ground - floors * fh;
    house += `<rect x="${x - 8}" y="${top - 12}" width="${w + 16}" height="12" fill="${fill(ink)}" ${stroke}/>`;
    house += `<rect x="${x}" y="${top}" width="${w}" height="${ground - top}" fill="${fill(body)}" ${stroke}/>`;
    for (let f = 0; f < floors; f++) for (let c = 0; c < 4; c++) {
      if (f === floors - 1 && (c === 1 || c === 2)) continue;
      const on = l.beds === 0 && f === 1 && c === 2;
      house += `<rect x="${x + 18 + c * 48}" y="${top + 12 + f * fh}" width="30" height="32" rx="2" fill="${on ? lit : windowFill}" ${ghost ? stroke : ''}/>`;
    }
    house += `<rect x="${x + w / 2 - 22}" y="${ground - 46}" width="44" height="46" fill="${fill(ink)}" opacity=".88" ${ghost ? stroke : ''}/>`;
    house += `<rect x="${x + w / 2 - 30}" y="${ground - 54}" width="60" height="8" fill="${fill(ink)}" ${ghost ? stroke : ''}/>`;
  } else {
    // craftsman bungalow: steep gable, porch, two floors when there is a room for rent
    const x = 100, w = 200, floors = l.type === 'room' || l.beds >= 2 ? 2 : 1, fh = 62, top = ground - floors * fh;
    house += `<path d="M${x - 16} ${top} L${x + w / 2} ${top - 70} L${x + w + 16} ${top} Z" fill="${fill(ink)}" ${stroke}/>`;
    house += `<rect x="${x}" y="${top}" width="${w}" height="${ground - top}" fill="${fill(body)}" ${stroke}/>`;
    house += `<rect x="${x + w / 2 - 14}" y="${top - 44}" width="28" height="26" rx="2" fill="${windowFill}" ${ghost ? stroke : ''}/>`;
    for (let f = 0; f < floors; f++) for (let c = 0; c < 3; c++) {
      if (f === floors - 1 && c === 1) continue;
      const on = l.type === 'room' && f === 0 && c === 0;
      house += `<rect x="${x + 22 + c * 62}" y="${top + 14 + f * fh}" width="32" height="34" rx="2" fill="${on ? lit : windowFill}" ${ghost ? stroke : ''}/>`;
    }
    house += `<rect x="${x + w / 2 - 18}" y="${ground - 50}" width="36" height="50" fill="${fill(ink)}" opacity=".88" ${ghost ? stroke : ''}/>`;
    house += `<path d="M${x - 10} ${ground - 56} H${x + w + 10}" stroke="${ink}" stroke-width="6" ${dash}/>`;
  }

  // the redwood: stacked tiers, taller for bigger homes, on the side chosen by the listing id
  const left = hash(l.id) % 2 === 0;
  const tx = left ? 42 : W - 42, tiers = 5, tw = 30, th = 30, base = ground;
  let tree = `<rect x="${tx - 3}" y="${base - 22}" width="6" height="22" fill="${ghost ? 'none' : '#5a3a2a'}" ${ghost ? stroke : ''}/>`;
  for (let i = 0; i < tiers; i++) {
    const y = base - 18 - i * (th - 6), half = tw - i * 4;
    tree += `<path d="M${tx - half} ${y} L${tx} ${y - th} L${tx + half} ${y} Z" fill="${ghost ? 'none' : '#2f4a3a'}" ${ghost ? stroke : ''}/>`;
  }
  const sun = l.ev && !ghost ? `<circle cx="${left ? W - 70 : 80}" cy="78" r="24" fill="#fff" opacity=".5"/>` : '';
  // The wide version widens the scene, not the house: more sky and lawn on both sides.
  const VW = wide ? 760 : W, VH = wide ? 330 : H, off = (VW - W) / 2, lift = VH - H;
  const svg = `<svg viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="xMidYMax slice" role="img" aria-label="Drawing of ${esc(l.title)}">
    <rect width="${VW}" height="${VH}" fill="${ghost ? '#f2f3f4' : sky}"/>
    <rect y="${ground + lift}" width="${VW}" height="${H - ground}" fill="${ghost ? '#e6e8ea' : ink}" opacity="${ghost ? 1 : 0.16}"/>
    <g transform="translate(${off} ${lift})">${sun}${house}${tree}</g>
    ${ghost ? `<text x="${VW / 2}" y="60" text-anchor="middle" font-family="-apple-system, system-ui, sans-serif" font-size="15" fill="${ink}">No photos checked</text>` : ''}
  </svg>`;
  return h('span', { class: 'art', html: svg });
}

// Photo or illustration. Photos resolve through the API (demo photos live in IndexedDB).
export function media(ctx, l, ref, { alt = '', wide = false } = {}) {
  if (!ref) return facade(l, { wide });
  const img = h('img', { alt, loading: 'lazy', decoding: 'async' });
  ctx.api.photoSrc(ref).then((src) => { if (src) img.src = src; else img.replaceWith(facade(l)); });
  img.onerror = () => img.replaceWith(facade(l));
  return img;
}

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// A modal sheet. Returns { close, body }. Escape and the scrim close it; focus moves in and back.
export function sheet({ title, body, foot, wide = false, onClose }) {
  const before = document.activeElement;
  const closeBtn = h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Close' }, icon('close'));
  const box = h('div', { class: `sheet${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-head' }, closeBtn, h('h2', {}, title), h('span')),
    h('div', { class: 'sheet-body' }, body),
    foot ? h('div', { class: 'sheet-foot' }, foot) : null);
  const scrim = h('div', { class: 'scrim' }, box);
  const close = () => {
    scrim.remove();
    document.removeEventListener('keydown', onKey);
    document.body.style.overflow = '';
    before?.focus?.();
    onClose?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      const f = [...box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  closeBtn.onclick = close;
  scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(scrim);
  document.body.style.overflow = 'hidden';
  (box.querySelector('[autofocus]') || closeBtn).focus();
  return { close, box };
}

// ---- form helpers
export const field = (label, input, hint) => h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
export const checkbox = (label, attrs = {}) => h('label', { class: 'check' }, h('input', { type: 'checkbox', ...attrs }), h('span', {}, label));
export const toggle = (attrs = {}) => h('span', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', ...attrs }));

export function stepper(label, value, { min = 0, max = 10, step = 1, onChange, format = (v) => v, sub }) {
  let v = value;
  const out = h('output', {}, format(v));
  const dec = h('button', { type: 'button', 'aria-label': `Fewer ${label.toLowerCase()}` }, icon('minus', 'sm'));
  const inc = h('button', { type: 'button', 'aria-label': `More ${label.toLowerCase()}` }, icon('plus', 'sm'));
  const sync = () => { out.textContent = format(v); dec.disabled = v <= min; inc.disabled = v >= max; };
  dec.onclick = () => { v = Math.max(min, +(v - step).toFixed(2)); sync(); onChange(v); };
  inc.onclick = () => { v = Math.min(max, +(v + step).toFixed(2)); sync(); onChange(v); };
  sync();
  return h('div', { class: 'stepper' }, h('div', {}, h('div', {}, label), sub ? h('div', { class: 'small muted' }, sub) : null), h('div', { class: 'ctl' }, dec, out, inc));
}

export function segmented(options, value, onChange, label) {
  const wrap = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  for (const [v, text] of options) {
    wrap.append(h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: (e) => {
      for (const b of wrap.children) b.setAttribute('aria-pressed', 'false');
      e.currentTarget.setAttribute('aria-pressed', 'true');
      onChange(v);
    } }, text));
  }
  return wrap;
}

export function empty(iconName, title, text, action) {
  return h('div', { class: 'empty' }, icon(iconName), h('h2', {}, title), h('p', {}, text), action || null);
}

export const errorText = (e) => (e?.errors?.length > 1 ? e.errors.join(' ') : e?.message || 'Something went wrong. Try again.');
