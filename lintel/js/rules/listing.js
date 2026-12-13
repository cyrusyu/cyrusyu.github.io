// What it takes to publish a listing. Same checks, and the same words, as the database's
// listing_publish_errors(), so demo mode and live mode tell a host the same thing.
import { checkListingText } from './fairHousing.js';
import { APPLICATION_FEE_CAP } from './money.js';

export const MAX_PHOTOS = 10;
export const ATTEST_KEYS = ['fairHousing', 'vouchers', 'oneYearLease', 'registry'];

export function publishErrors(l, { ownerVerified }) {
  const errs = [];
  const s = l.standards || {};
  if (!ownerVerified) errs.push('Verify your ID and ownership before publishing.');
  if (!String(l.title || '').trim()) errs.push('Add a title.');
  if (!String(l.address || '').trim()) errs.push('Add the street address.');
  const rent = Number(l.rent) || 0;
  if (rent <= 0) errs.push('Enter the monthly rent.');
  if ((Number(l.deposit) || 0) > rent * (l.attest?.smallLandlord ? 2 : 1)) errs.push('California limits the deposit to one month’s rent (two only for small landlords).');
  if ((Number(l.appFee) || 0) > APPLICATION_FEE_CAP) errs.push(`California caps screening fees at $${APPLICATION_FEE_CAP}.`);
  const mc = Number(s.minCredit);
  if (!(mc >= 300 && mc <= 850)) errs.push('Minimum credit score must be between 300 and 850.');
  const im = Number(s.incomeMultiple);
  if (!(im > 0 && im <= 3)) errs.push('Income requirement can be at most 3× rent.');
  if (!(Number(s.maxOccupants) >= 1)) errs.push('Set how many people can live here.');
  if ((l.photos || []).length > MAX_PHOTOS) errs.push('Use at most 10 photos.');
  if (!ATTEST_KEYS.every((k) => l.attest?.[k])) errs.push('Confirm every statement under “Your commitments”.');
  for (const f of checkListingText(`${l.title || ''}\n${l.description || ''}`)) errs.push(`Rewrite “${f.phrase}”: ${f.why}`);
  return errs;
}
