// Turning a renter's profile into an application: only what screening needs, plus what the renter
// chose to share.
import { meetsStandards } from './rules/screening.js';
import { screeningInput } from './store.js';

export const REQUIRED_STEPS = ['identity', 'credit', 'income'];

export function readyToApply(p) {
  return REQUIRED_STEPS.every((k) => p[k].status === 'verified') && p.name.trim() && Number(p.occupants) >= 1;
}

export function sharedSnapshot(p) {
  const optional = {};
  if (p.share.employer && p.income.employer) optional.employer = p.income.employer;
  for (const k of ['schedule', 'social', 'guests', 'about']) if (p.share[k] && p.lifestyle[k]) optional[k] = p.lifestyle[k];
  if (p.share.wfh) optional.wfh = p.lifestyle.wfh ? 'Works from home' : 'Works on site';
  const s = screeningInput(p);
  return {
    name: p.name.trim(), identityVerified: true, incomeVerified: true,
    monthlyIncome: s.monthlyIncome, creditScore: s.creditScore, bureau: p.credit.bureau,
    occupants: s.occupants, moveIn: p.moveIn, pets: { ...p.pets }, smoker: p.smoker,
    subsidy: p.subsidy, subsidyAmount: s.subsidyAmount, altProofOfPayment: p.altProofOfPayment,
    optional,
  };
}

export function createApplication(state, listing, now = new Date()) {
  const existing = state.applications.find((a) => a.mine && a.listingId === listing.id && a.status !== 'withdrawn');
  if (existing) return existing;
  const shared = sharedSnapshot(state.passport);
  const app = {
    id: `app-${now.getTime().toString(36)}`, listingId: listing.id, mine: true,
    receivedAt: now.toISOString(), status: 'submitted', consent: false, shared,
    meets: meetsStandards(shared, listing.standards, listing.rent), demoRecords: [],
  };
  state.applications.push(app);
  return app;
}

export const OPTIONAL_LABELS = { employer: 'Job or school', schedule: 'Daily schedule', social: 'At home', wfh: 'Work from home', guests: 'Guests', about: 'Note to landlords' };
