// App state, kept in the browser only (localStorage). Nothing leaves the device in this prototype.
import { DEMO_APPLICATIONS } from './data/applicants.js';
import { DEFAULT_COMMISSION_RATE } from './rules/money.js';

export const KEY = 'lintel.v1';

export function freshPassport() {
  return {
    name: '', email: '',
    identity: { status: 'none' },
    credit: { status: 'none' },
    income: { status: 'none', monthlyIncome: '', employer: '' },
    subsidy: false, subsidyAmount: '', altProofOfPayment: false,
    occupants: 1, moveIn: '', budget: '',
    pets: { cats: 0, dogs: 0 }, smoker: false,
    lifestyle: { schedule: '', social: '', wfh: false, guests: '', about: '' },
    // "Share if you choose" fields. Off until the renter turns them on.
    share: { employer: false, schedule: false, social: false, wfh: false, guests: false, about: false },
  };
}

export function freshState() {
  return {
    role: 'renter',
    passport: freshPassport(),
    applications: DEMO_APPLICATIONS.map((a) => structuredClone(a)),
    myListings: [],
    foundListings: [],
    saved: [],
    landlord: { name: '', identity: 'none', ownership: 'none', manages: ['pa-102'] },
    settings: { commissionRate: DEFAULT_COMMISSION_RATE },
  };
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Keep only keys whose type matches the fresh state, so old or damaged saves can't break the app.
function mergeShape(fresh, saved) {
  if (!isObj(saved)) return fresh;
  const out = { ...fresh };
  for (const k of Object.keys(fresh)) {
    const f = fresh[k], s = saved[k];
    if (s === undefined) continue;
    if (Array.isArray(f)) out[k] = Array.isArray(s) ? s : f;
    else if (isObj(f)) out[k] = mergeShape(f, s);
    else if (typeof s === typeof f || (f === '' && typeof s === 'number')) out[k] = s;
  }
  return out;
}

export function loadState(storage) {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return freshState();
    return mergeShape(freshState(), JSON.parse(raw));
  } catch {
    return freshState();
  }
}

export function saveState(storage, state) {
  try { storage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked: keep going in memory */ }
}

// The flat view of a passport that screening standards are checked against.
export function screeningInput(p) {
  return {
    monthlyIncome: Number(p.income.monthlyIncome) || 0,
    creditScore: p.credit.score ?? 0,
    pets: p.pets, smoker: p.smoker, occupants: Number(p.occupants) || 1,
    subsidy: p.subsidy, subsidyAmount: Number(p.subsidyAmount) || 0, altProofOfPayment: p.altProofOfPayment,
  };
}
