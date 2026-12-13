// Leaflet map with price pins. Tiles come from OpenStreetMap; if they can't load, pins still show.
import { h, money } from '../ui.js';
import { card } from './card.js';

const short = (n) => (n >= 10000 ? `$${Math.round(n / 1000)}k` : money(n));

export function listingMap(el, ctx, listings, { zoom, onSelect, single = false } = {}) {
  if (!window.L) { el.append(h('p', { class: 'map-note' }, 'Map unavailable')); return { highlight() {}, destroy() {} }; }
  const map = L.map(el, { zoomControl: true, scrollWheelZoom: !single, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const markers = new Map();
  for (const l of listings) {
    if (typeof l.lat !== 'number' || typeof l.lng !== 'number') continue;
    const html = single ? '<div class="pin sel" style="padding:8px"><svg class="ico sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10.5L12 4l8 6.5V20h-5v-6H9v6H4z"/></svg></div>'
      : `<div class="pin${l.verified ? '' : ' unv'}">${short(l.rent)}</div>`;
    const icon = L.divIcon({ className: 'pin-wrap', html, iconSize: null });
    const m = L.marker([l.lat, l.lng], { icon, keyboard: !single, title: `${l.title}, ${money(l.rent)} a month`, riseOnHover: true }).addTo(map);
    if (!single) m.bindPopup(() => card(ctx, l, { compact: true }), { closeButton: false, offset: [0, -8], maxWidth: 260 });
    m.on('click', () => onSelect?.(l.id));
    markers.set(l.id, m);
  }
  const pts = [...markers.values()].map((m) => m.getLatLng());
  if (single && pts.length) map.setView(pts[0], zoom || 15);
  else if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.12), { maxZoom: zoom || 15 });
  else map.setView([37.4419, -122.143], 13);
  const ro = new ResizeObserver(() => map.invalidateSize());
  ro.observe(el);
  return {
    map,
    highlight(id) {
      for (const [k, m] of markers) {
        const pin = m.getElement()?.querySelector('.pin');
        if (!pin) continue;
        pin.classList.toggle('hot', k === id);
        m.setZIndexOffset(k === id ? 1000 : 0);
      }
    },
    destroy() { ro.disconnect(); map.remove(); },
  };
}
