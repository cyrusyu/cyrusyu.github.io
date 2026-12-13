// The order an application moves in. California's fair-chance housing rules put the background
// check after a conditional yes, and require a look at the person's circumstances (and a chance for
// them to respond) before a record can be held against them.
import { considerableRecords, adverseActionNotice, RESPONSE_DAYS } from './rules/screening.js';
import { commission } from './rules/money.js';

export const SCREENING_BUREAU = { name: 'Demo Screening Bureau', phone: '(000) 000-0000', site: 'example.com/demo-bureau' };

export const STEPS = ['Sent', 'Conditional yes', 'Record review', 'Check complete', 'Approved', 'Lease signed']; // STEPS[i - 1] names the status with step index i
const INDEX = { submitted: 1, conditional: 2, cleared: 4, review: 3, approved: 5, leased: 6 };

export function stepIndex(app) {
  if (app.status === 'denied' || app.status === 'withdrawn') return app.stoppedAt ?? 1;
  return INDEX[app.status] ?? 0;
}

const log = (app, status, now, note) => {
  app.history = app.history || [];
  app.history.push({ status, at: now.toISOString(), ...(note ? { note } : {}) });
};
const set = (app, status, now, note) => { app.status = status; log(app, status, now, note); };

export function conditionalApprove(app, now = new Date()) {
  if (app.status !== 'submitted') throw new Error('Only a new application can get a conditional yes.');
  set(app, 'conditional', now);
  if (!app.mine) app.consent = true; // fictional demo renters say yes on their own
}

export function giveConsent(app, now = new Date()) {
  if (app.status !== 'conditional') throw new Error('Consent is asked for only after a conditional yes.');
  app.consent = true;
  log(app, 'consent', now);
}

export function runBackgroundCheck(app, now = new Date()) {
  if (app.status !== 'conditional') throw new Error('Background checks run only after a conditional yes.');
  if (!app.consent) throw new Error('The renter has not given consent for a background check yet.');
  app.records = considerableRecords(app.demoRecords);
  app.excludedCount = (app.demoRecords || []).length - app.records.length;
  if (app.records.length) {
    app.reviewDue = new Date(now.getTime() + RESPONSE_DAYS * 864e5).toISOString();
    set(app, 'review', now);
  } else set(app, 'cleared', now);
}

export function respond(app, text, now = new Date()) {
  if (app.status !== 'review') throw new Error('Nothing to respond to.');
  app.response = { text: String(text).trim(), at: now.toISOString() };
  log(app, 'response', now);
}

export function assess(app, { nature, timeSince, rehabilitation, relevance }, now = new Date()) {
  if (app.status !== 'review') throw new Error('No record to assess.');
  app.assessment = { nature, timeSince, rehabilitation, relevance, at: now.toISOString() };
  log(app, 'assessment', now);
}

const assessed = (a) => a.assessment && ['nature', 'timeSince', 'rehabilitation', 'relevance'].every((k) => String(a.assessment[k] || '').trim());

export function canDecideOnRecord(app, now = new Date()) {
  if (app.status !== 'review') return false;
  const windowOver = now.getTime() >= new Date(app.reviewDue).getTime();
  return Boolean(assessed(app) && (app.response || windowOver));
}

export function approve(app, now = new Date()) {
  if (!['conditional', 'cleared', 'review'].includes(app.status)) throw new Error('Give a conditional yes and finish or skip the background check first.');
  set(app, 'approved', now);
}

export function deny(app, listing, reasons, now = new Date()) {
  if (!reasons || !reasons.length) throw new Error('Give at least one reason. The renter gets it in writing.');
  if (app.status === 'review' && !canDecideOnRecord(app, now)) {
    throw new Error('Finish the individualized assessment and wait for the renter’s response or the end of the 7-day window.');
  }
  if (!['submitted', 'conditional', 'cleared', 'review'].includes(app.status)) throw new Error('This application is already decided.');
  app.stoppedAt = stepIndex(app);
  app.notice = adverseActionNotice({ renterName: app.shared.name, address: `${listing.address}, ${listing.city}`, bureau: SCREENING_BUREAU, reasons, date: now });
  set(app, 'denied', now);
}

export function signLease(app, listing, rate, now = new Date()) {
  if (app.status !== 'approved') throw new Error('Only an approved application can sign a lease.');
  app.commission = { amount: commission(listing.rent, rate), rate, paidBy: 'landlord' };
  set(app, 'leased', now);
}

export function withdraw(app, now = new Date()) {
  if (['leased', 'denied', 'withdrawn'].includes(app.status)) return;
  app.stoppedAt = stepIndex(app);
  set(app, 'withdrawn', now);
}
