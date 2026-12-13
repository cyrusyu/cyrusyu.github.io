// Landlord-side rules: what it takes to publish, which reasons a denial may give, and queue order.
import { checkListingText } from './rules/fairHousing.js';
import { validateMoney } from './rules/money.js';

export const ATTESTATIONS = {
  fairHousing: 'I will choose tenants only by the standards set here and will not consider race, religion, family, disability, source of income or any other protected trait.',
  vouchers: 'I accept Section 8 and other housing assistance, and will accept other proof of payment from renters with a subsidy instead of a credit score.',
  oneYearLease: 'Where Palo Alto’s rental rules require it, I offer a lease of at least one year.',
  registry: 'Where the city requires it, this property is registered in its rental registry.',
};

export function emptyListingForm() {
  return {
    title: '', address: '', city: 'Palo Alto', rent: '', deposit: '', appFee: '0', beds: '1', baths: '1', sqft: '', type: 'entire',
    availableFrom: '', leaseMonths: '12', description: '', cats: false, dogs: 'none', laundry: 'shared', parking: false, ev: false,
    ac: false, dishwasher: false, utilitiesIncluded: false, furnished: false, stepFree: false,
    incomeMultiple: '3', minCredit: '650', maxOccupants: '2', smokingAllowed: false,
    attest: { fairHousing: false, vouchers: false, oneYearLease: false, registry: false, smallLandlord: false },
  };
}

const CENTER = { 'Palo Alto': [37.4419, -122.143], 'Menlo Park': [37.453, -122.1817], 'Mountain View': [37.3861, -122.0839], 'Los Altos': [37.3852, -122.1141], 'East Palo Alto': [37.4688, -122.1411] };
export const LANDLORD_CITIES = Object.keys(CENTER);

export function buildLandlordListing(f, landlord, now = new Date()) {
  const errors = [];
  if (!landlord.verified) errors.push('Verify your ID and ownership before publishing.');
  if (!f.title.trim()) errors.push('Add a title.');
  if (!f.address.trim()) errors.push('Add the street address.');
  const rent = Number(f.rent), deposit = Number(f.deposit) || 0, appFee = Number(f.appFee) || 0;
  errors.push(...validateMoney({ rent, deposit, appFee, smallLandlord: f.attest.smallLandlord }));
  const minCredit = Number(f.minCredit), incomeMultiple = Number(f.incomeMultiple), maxOccupants = Number(f.maxOccupants);
  if (!(minCredit >= 300 && minCredit <= 850)) errors.push('Minimum credit score must be between 300 and 850.');
  if (!(incomeMultiple > 0 && incomeMultiple <= 3)) errors.push('Income requirement can be at most 3× rent on Lintel.');
  if (!(maxOccupants >= 1)) errors.push('Set how many people can live here.');
  for (const k of Object.keys(ATTESTATIONS)) if (!f.attest[k]) errors.push('Confirm every statement under “Your commitments”.');
  const flags = checkListingText(`${f.title}\n${f.description}`);
  const unique = [...new Set(errors)];
  if (unique.length || flags.length) return { errors: unique, flags, listing: null };

  const [lat, lng] = CENTER[f.city] || CENTER['Palo Alto'];
  const jitter = () => (Math.random() - 0.5) * 0.01;
  return {
    errors: [], flags: [],
    listing: {
      id: `mine-${now.getTime().toString(36)}`, mine: true, verified: true, source: 'lintel', rating: null,
      title: f.title.trim(), address: f.address.trim(), city: f.city, lat: lat + jitter(), lng: lng + jitter(),
      rent, deposit, appFee, beds: Number(f.beds), baths: Number(f.baths), sqft: Number(f.sqft) || 0, type: f.type,
      availableFrom: f.availableFrom || now.toISOString().slice(0, 10), leaseMonths: [Number(f.leaseMonths) || 12],
      cats: f.cats, dogs: f.dogs, laundry: f.laundry, parking: f.parking, ev: f.ev, ac: f.ac, dishwasher: f.dishwasher,
      utilitiesIncluded: f.utilitiesIncluded, furnished: f.furnished, stepFree: f.stepFree, smallLandlord: f.attest.smallLandlord,
      description: f.description.trim(), postedAt: now.toISOString().slice(0, 10), palette: ['#c9d8e6', '#3d5a80'],
      standards: { incomeMultiple, minCredit, maxOccupants, smokingAllowed: f.smokingAllowed, petsAllowed: { cats: f.cats, dogs: f.dogs !== 'none' } },
    },
  };
}

export const EARLIER_APPLICANT = 'The home was rented to an applicant who applied earlier.';

// A denial may only cite these, so reasons stay tied to the published standards.
export function denialReasons(app) {
  const out = [...(app.meets?.reasons || [])];
  if (app.status === 'review' && app.records?.length) {
    out.unshift(`After an individualized assessment of ${app.records.map((r) => `${r.offense} (${r.year})`).join(', ')}: ${app.assessment?.relevance || ''}`.trim());
  }
  out.push(EARLIER_APPLICANT);
  return out;
}

export function queueFor(applications, listingId) {
  return applications.filter((a) => a.listingId === listingId).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
}

// California (AB 2493) expects applications to be considered in the order received. Lintel holds a
// landlord to that: a later applicant can't get a conditional yes while an earlier one who meets the
// standards is still waiting for a decision.
export function blockedByEarlier(queue, app) {
  for (const other of queue) {
    if (other === app) return null;
    if (other.status === 'submitted' && other.meets?.meets) return other;
  }
  return null;
}
