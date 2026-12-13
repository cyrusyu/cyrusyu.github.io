import { PLACES } from './data/places.js';

export const DEFAULT_FILTERS = {
  q: '', minRent: '', maxRent: '', minBeds: '', minBaths: '', minSqft: '', type: 'any',
  availableBy: '', leaseMonths: '', cats: false, dogs: '', laundry: 'any', parking: false, ev: false,
  ac: false, dishwasher: false, utilitiesIncluded: false, furnished: false, stepFree: false,
  maxDeposit: '', maxAppFee: '', near: { place: '', miles: '' }, verifiedOnly: false, minRating: '',
};

const set = (v) => v !== '' && v !== null && v !== undefined && !Number.isNaN(Number(v));
const placeById = (id) => PLACES.find((p) => p.id === id);
const BOOLS = ['cats', 'parking', 'ev', 'ac', 'dishwasher', 'utilitiesIncluded', 'furnished', 'stepFree'];

export function distanceMiles(a, b) {
  const R = 3958.8, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Rough door-to-door estimates from straight-line distance (streets add ~30%).
export function commuteMinutes(miles) {
  const road = miles * 1.3;
  return {
    bike: Math.round((road / 11) * 60 + 2),
    drive: Math.round((road / 25) * 60 + 4),
    transit: Math.round((road / 12) * 60 + 12),
  };
}

export function filterListings(listings, f) {
  const q = (f.q || '').trim().toLowerCase();
  const place = f.near && f.near.place ? placeById(f.near.place) : null;
  return listings.filter((l) => {
    if (q && !`${l.title} ${l.address} ${l.city}`.toLowerCase().includes(q)) return false;
    if (set(f.minRent) && l.rent < Number(f.minRent)) return false;
    if (set(f.maxRent) && l.rent > Number(f.maxRent)) return false;
    if (set(f.minBeds) && l.beds < Number(f.minBeds)) return false;
    if (set(f.minBaths) && l.baths < Number(f.minBaths)) return false;
    if (set(f.minSqft) && l.sqft < Number(f.minSqft)) return false;
    if (f.type && f.type !== 'any' && l.type !== f.type) return false;
    if (f.availableBy && l.availableFrom > f.availableBy) return false;
    if (set(f.leaseMonths) && !l.leaseMonths.includes(Number(f.leaseMonths))) return false;
    if (f.dogs === 'any' && l.dogs !== 'any') return false;
    if (f.dogs === 'small' && l.dogs === 'none') return false;
    if (f.laundry === 'unit' && l.laundry !== 'unit') return false;
    for (const k of BOOLS) if (f[k] && !l[k]) return false;
    if (set(f.maxDeposit) && l.deposit > Number(f.maxDeposit)) return false;
    if (set(f.maxAppFee) && l.appFee > Number(f.maxAppFee)) return false;
    if (place && set(f.near.miles) && distanceMiles(place, l) > Number(f.near.miles)) return false;
    if (f.verifiedOnly && !l.verified) return false;
    if (set(f.minRating) && !(l.rating >= Number(f.minRating))) return false;
    return true;
  });
}

export function sortListings(listings, by, placeId) {
  const xs = [...listings];
  const place = placeById(placeId) || placeById('downtown-pa');
  const cmp = {
    'price-asc': (a, b) => a.rent - b.rent,
    'price-desc': (a, b) => b.rent - a.rent,
    newest: (a, b) => b.postedAt.localeCompare(a.postedAt),
    distance: (a, b) => distanceMiles(place, a) - distanceMiles(place, b),
  }[by];
  return cmp ? xs.sort(cmp) : xs;
}
