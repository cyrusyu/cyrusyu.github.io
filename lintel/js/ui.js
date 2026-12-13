// Small DOM helpers shared by the views.
import { esc } from './escape.js';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const money = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const dateText = (iso) => (iso ? new Date(iso + (iso.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
export const bedsText = (l) => (l.type === 'room' ? 'Private room' : l.beds === 0 ? 'Studio' : `${l.beds} bed`);

const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>';
const Q = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 4.5v4.5M8 11v.5" stroke="currentColor" stroke-width="2"/></svg>';

export function badge(l) {
  return l.verified
    ? h('span', { class: 'badge ok', html: `${CHECK} Verified landlord` })
    : h('span', { class: 'badge warn', html: `${Q} Unverified · from ${l.source === 'facebook' ? 'Facebook' : l.source === 'craigslist' ? 'Craigslist' : 'another site'}` });
}

// A facade drawn from the listing itself: windows follow bedrooms, a lit window marks a room for
// rent, and unverified listings are drawn as an outline only.
export function facade(l) {
  const [sky, body] = (l.palette || []).every((c) => /^#[0-9a-f]{6}$/i.test(c)) && l.palette ? l.palette : ['#dfe6ec', '#6b7c8c'];
  const W = 320, H = 200, ground = 180;
  const floors = l.type === 'room' || l.beds >= 2 ? 2 : 1;
  const bw = 170 + Math.min(l.beds, 3) * 22, bx = (W - bw) / 2, fh = 56, top = ground - floors * fh;
  const cols = Math.min(5, Math.max(3, l.beds + 2));
  const ghost = !l.verified;
  const fill = ghost ? 'none' : body;
  const stroke = ghost ? '#8a96a1' : 'none';
  let win = '';
  const cell = (bw - 24) / cols;
  for (let f = 0; f < floors; f++) {
    for (let c = 0; c < cols; c++) {
      const wx = bx + 12 + c * cell + (cell - 22) / 2;
      const wy = top + 14 + f * fh;
      if (f === floors - 1 && Math.abs(wx + 11 - W / 2) < 30) continue; // leave room for the door
      const lit = l.type === 'room' && f === 0 && c === 0;
      win += `<rect x="${wx}" y="${wy}" width="22" height="28" rx="2" fill="${lit ? '#ffd166' : ghost ? 'none' : '#f4f7f9'}" stroke="${ghost ? '#8a96a1' : 'none'}" ${ghost ? 'stroke-dasharray="3 3"' : ''} opacity="${ghost ? 1 : 0.92}"/>`;
    }
  }
  const dx = W / 2 - 15, dy = ground - 42;
  const roof = l.type === 'room' || l.city === 'Mountain View'
    ? `<rect x="${bx - 6}" y="${top - 10}" width="${bw + 12}" height="10" fill="${ghost ? 'none' : '#1d2a36'}" stroke="${stroke}"/>`
    : `<path d="M${bx - 10} ${top} L${W / 2} ${top - 38} L${bx + bw + 10} ${top} Z" fill="${ghost ? 'none' : '#1d2a36'}" stroke="${stroke}" ${ghost ? 'stroke-dasharray="4 4"' : ''}/>`;
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Illustration of ${esc(l.title)}">
    <rect width="${W}" height="${H}" fill="${ghost ? '#f1f3f5' : sky}"/>
    ${l.ev && !ghost ? `<circle cx="${W - 40}" cy="40" r="16" fill="#fff" opacity=".55"/>` : ''}
    <rect x="0" y="${ground}" width="${W}" height="${H - ground}" fill="${ghost ? '#e2e6ea' : '#1d2a36'}" opacity="${ghost ? 1 : 0.18}"/>
    ${roof}
    <rect x="${bx}" y="${top}" width="${bw}" height="${ground - top}" fill="${fill}" stroke="${stroke}" ${ghost ? 'stroke-dasharray="4 4" stroke-width="1.5"' : ''}/>
    ${win}
    <rect x="${dx - 6}" y="${dy - 7}" width="42" height="7" rx="1" fill="${ghost ? '#8a96a1' : '#1d2a36'}"/>
    <rect x="${dx}" y="${dy}" width="30" height="42" fill="${ghost ? 'none' : '#1d2a36'}" stroke="${stroke}" opacity="${ghost ? 1 : 0.85}"/>
    <circle cx="${dx + 23}" cy="${dy + 22}" r="2" fill="${ghost ? '#8a96a1' : '#fff'}"/>
    ${ghost ? `<text x="${W / 2}" y="${top - 46 < 14 ? 18 : top - 46}" text-anchor="middle" font-family="inherit" font-size="12" fill="#8a96a1">Photos not checked</text>` : ''}
  </svg>`;
  const wrap = document.createElement('span');
  wrap.className = 'art';
  wrap.innerHTML = svg;
  return wrap;
}

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

export const field = (labelText, input, hint) => h('div', { class: 'field' }, h('label', {}, labelText, input), hint ? h('div', { class: 'hint' }, hint) : null);
export const check = (labelText, attrs) => h('label', { class: 'check' }, h('input', { type: 'checkbox', ...attrs }), labelText);
