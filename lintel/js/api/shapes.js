// The client-side shapes every view uses, and the mapping to and from Supabase rows. The demo
// backend stores the client shapes directly.
import { sourceOf, CITY_CENTERS } from '../foundListing.js';

const num = (v, d = 0) => (v === null || v === undefined || v === '' ? d : Number(v));
const day = (ts) => (ts ? String(ts).slice(0, 10) : '');

export const LISTING_DEFAULTS = {
  title: '', description: '', address: '', city: 'Palo Alto', lat: null, lng: null, type: 'entire', beds: 1, baths: 1, sqft: 0,
  rent: 0, deposit: 0, appFee: 0, availableFrom: '', leaseMonths: [12], cats: false, dogs: 'none', laundry: 'shared',
  parking: false, ev: false, ac: false, dishwasher: false, utilitiesIncluded: false, furnished: false, stepFree: false,
  smallLandlord: false, photos: [],
  standards: { incomeMultiple: 3, minCredit: 650, maxOccupants: 2, smokingAllowed: false },
  attest: { fairHousing: false, vouchers: false, oneYearLease: false, registry: false, smallLandlord: false },
};

export function withStandards(l) {
  const s = { ...LISTING_DEFAULTS.standards, ...(l.standards || {}) };
  return { ...s, petsAllowed: { cats: !!l.cats, dogs: l.dogs !== 'none' } };
}

export function rowToListing(r, me) {
  const l = {
    id: r.id, ownerId: r.owner_id, status: r.status, mine: !!me && r.owner_id === me, verified: true, source: 'lintel',
    title: r.title, description: r.description, address: r.address, city: r.city, lat: r.lat, lng: r.lng, type: r.type,
    beds: num(r.beds), baths: num(r.baths, 1), sqft: num(r.sqft), rent: num(r.rent), deposit: num(r.deposit), appFee: num(r.app_fee),
    availableFrom: r.available_from || '', leaseMonths: r.lease_months || [12], cats: r.cats, dogs: r.dogs, laundry: r.laundry,
    parking: r.parking, ev: r.ev, ac: r.ac, dishwasher: r.dishwasher, utilitiesIncluded: r.utilities_included,
    furnished: r.furnished, stepFree: r.step_free, smallLandlord: r.small_landlord, attest: r.attest || {},
    photos: r.photos || [], postedAt: day(r.published_at || r.created_at), rating: null,
    standards: { incomeMultiple: num(r.income_multiple, 3), minCredit: num(r.min_credit, 650), maxOccupants: num(r.max_occupants, 2), smokingAllowed: !!r.smoking_allowed },
  };
  l.standards = withStandards(l);
  return l;
}

// Only editable columns: owner, status and timestamps are the database's business.
export function listingToRow(l) {
  const s = { ...LISTING_DEFAULTS.standards, ...(l.standards || {}) };
  return {
    title: l.title ?? '', description: l.description ?? '', address: l.address ?? '', city: l.city ?? 'Palo Alto',
    lat: l.lat ?? null, lng: l.lng ?? null, type: l.type ?? 'entire', beds: num(l.beds, 1), baths: num(l.baths, 1), sqft: num(l.sqft),
    rent: num(l.rent), deposit: num(l.deposit), app_fee: num(l.appFee), available_from: l.availableFrom || null,
    lease_months: l.leaseMonths?.length ? l.leaseMonths.map(Number) : [12], cats: !!l.cats, dogs: l.dogs || 'none',
    laundry: l.laundry || 'shared', parking: !!l.parking, ev: !!l.ev, ac: !!l.ac, dishwasher: !!l.dishwasher,
    utilities_included: !!l.utilitiesIncluded, furnished: !!l.furnished, step_free: !!l.stepFree,
    small_landlord: !!(l.attest?.smallLandlord ?? l.smallLandlord), attest: l.attest || {},
    income_multiple: num(s.incomeMultiple, 3), min_credit: num(s.minCredit, 650), max_occupants: num(s.maxOccupants, 2),
    smoking_allowed: !!s.smokingAllowed,
  };
}

export function foundToListing(r, me) {
  const [lat, lng] = CITY_CENTERS[r.city] || CITY_CENTERS['Palo Alto'];
  let host = '';
  try { host = new URL(r.url).hostname; } catch { /* keep blank */ }
  return {
    id: r.id, ownerId: null, addedBy: r.added_by, addedByMe: !!me && r.added_by === me, status: 'published', verified: false,
    source: sourceOf(host), sourceUrl: r.url, title: r.title, address: `${r.city} (exact address not given)`, city: r.city,
    lat, lng, rent: num(r.rent), deposit: num(r.rent), appFee: 0, beds: num(r.beds), baths: 1, sqft: 0, type: r.type,
    availableFrom: r.available_from || '', leaseMonths: [12], cats: false, dogs: 'none', laundry: 'none', parking: false,
    ev: false, ac: false, dishwasher: false, utilitiesIncluded: false, furnished: false, stepFree: false, rating: null,
    standards: null, photos: [], postedAt: day(r.created_at),
    description: 'Added by a Lintel user from another site. Details are as they typed them; check everything on the original listing.',
  };
}

export function rowToApplication(r, me) {
  return {
    id: r.id, listingId: r.listing_id, renterId: r.renter_id, landlordId: r.landlord_id, mine: r.renter_id === me,
    receivedAt: r.received_at, status: r.status, consent: r.consent, shared: r.snapshot, meets: r.meets, records: r.records || [],
    excludedCount: r.excluded_count || 0, reviewDue: r.review_due, response: r.response, assessment: r.assessment,
    notice: r.notice, stoppedAt: r.stopped_at, commission: r.commission, history: r.history || [],
  };
}

export const RENTER_DEFAULTS = {
  fullName: '', email: '', monthlyIncome: 0, employer: '', subsidy: false, subsidyAmount: 0, altProofOfPayment: false,
  occupants: 1, moveIn: '', budget: '', cats: 0, dogs: 0, smoker: false,
  lifestyle: { schedule: '', social: '', wfh: false, guests: '', about: '' },
  share: { employer: false, schedule: false, social: false, wfh: false, guests: false, about: false },
};

export function rowToRenter(r) {
  if (!r) return structuredClone(RENTER_DEFAULTS);
  return {
    fullName: r.full_name || '', email: r.email || '', monthlyIncome: num(r.monthly_income), employer: r.employer || '',
    subsidy: !!r.subsidy, subsidyAmount: num(r.subsidy_amount), altProofOfPayment: !!r.alt_proof_of_payment,
    occupants: num(r.occupants, 1), moveIn: r.move_in || '', budget: r.budget === null || r.budget === undefined ? '' : num(r.budget),
    cats: num(r.cats), dogs: num(r.dogs), smoker: !!r.smoker,
    lifestyle: { ...RENTER_DEFAULTS.lifestyle, ...(r.lifestyle || {}) }, share: { ...RENTER_DEFAULTS.share, ...(r.share || {}) },
  };
}

export function renterToRow(p) {
  return {
    full_name: p.fullName || '', email: p.email || '', monthly_income: num(p.monthlyIncome), employer: p.employer || '',
    subsidy: !!p.subsidy, subsidy_amount: num(p.subsidyAmount), alt_proof_of_payment: !!p.altProofOfPayment,
    occupants: Math.max(1, num(p.occupants, 1)), move_in: p.moveIn || null, budget: p.budget === '' || p.budget === null || p.budget === undefined ? null : num(p.budget),
    cats: num(p.cats), dogs: num(p.dogs), smoker: !!p.smoker,
    lifestyle: { ...RENTER_DEFAULTS.lifestyle, ...(p.lifestyle || {}) }, share: { ...RENTER_DEFAULTS.share, ...(p.share || {}) },
  };
}

export const rowToProfile = (r) => r && ({
  id: r.id, displayName: r.display_name || '', about: r.about || '', city: r.city || '', avatarUrl: r.avatar_url || '',
  identityVerified: !!r.identity_verified, ownerVerified: !!r.owner_verified, createdAt: r.created_at,
});
