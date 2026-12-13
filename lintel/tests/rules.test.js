import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkListingText, PROTECTED_TRAITS } from '../js/rules/fairHousing.js';
import { APPLICATION_FEE_CAP, maxDeposit, validateMoney, commission } from '../js/rules/money.js';
import { meetsStandards, considerableRecords, adverseActionNotice } from '../js/rules/screening.js';

const traits = (text) => checkListingText(text).map((f) => f.trait).sort();

test('flags "no kids" and "no Section 8"', () => {
  assert.deepEqual(traits('No kids, no Section 8!'), ['familial status', 'source of income']);
});

test('flags phrase variants: case, spacing, hyphens, synonyms', () => {
  assert.deepEqual(traits('NO  CHILDREN please'), ['familial status']);
  assert.deepEqual(traits('no section-8'), ['source of income']);
  assert.deepEqual(traits('Adults only building'), ['familial status']);
  assert.deepEqual(traits('No vouchers accepted'), ['source of income']);
  assert.deepEqual(traits('Perfect for a single professional'), ['familial status', 'marital status']);
  assert.deepEqual(traits('Christian household'), ['religion']);
  assert.deepEqual(traits('English speakers only'), ['national origin']);
  assert.deepEqual(traits('No wheelchairs'), ['disability']);
  assert.deepEqual(traits('Must be a US citizen'), ['citizenship / immigration status']);
});

test('does not flag innocent wording', () => {
  assert.deepEqual(checkListingText('Kidney-shaped pool, no smoking, no pets over 30 lb'), []);
  assert.deepEqual(checkListingText('Near Christian Ave park; family room with fireplace'), []);
  assert.deepEqual(checkListingText(''), []);
});

test('each finding says why', () => {
  const [f] = checkListingText('no kids');
  assert.equal(f.phrase.toLowerCase(), 'no kids');
  assert.ok(f.why.length > 10);
});

test('protected traits list includes race and source of income', () => {
  assert.ok(PROTECTED_TRAITS.some((t) => /race/i.test(t)));
  assert.ok(PROTECTED_TRAITS.some((t) => /source of income/i.test(t)));
});

test('deposit cap is one month, two for small landlords', () => {
  assert.equal(maxDeposit(3000, false), 3000);
  assert.equal(maxDeposit(3000, true), 6000);
});

test('validateMoney: exactly one month passes, a dollar over fails', () => {
  assert.deepEqual(validateMoney({ rent: 3000, deposit: 3000, appFee: 10 }), []);
  assert.equal(validateMoney({ rent: 3000, deposit: 3001, appFee: 10 }).length, 1);
});

test('validateMoney: application fee over the cap fails', () => {
  assert.equal(APPLICATION_FEE_CAP, 62.02);
  assert.equal(validateMoney({ rent: 3000, deposit: 1000, appFee: 70 }).length, 1);
  assert.deepEqual(validateMoney({ rent: 3000, deposit: 1000, appFee: 62.02 }), []);
});

test('validateMoney: rent must be positive', () => {
  assert.equal(validateMoney({ rent: 0, deposit: 0, appFee: 0 }).length, 1);
});

test('commission defaults to 8% of first month, rounded to cents', () => {
  assert.equal(commission(3200), 256);
  assert.equal(commission(3333.33, 0.08), 266.67);
});

const standards = { incomeMultiple: 3, minCredit: 650, petsAllowed: { cats: true, dogs: false }, smokingAllowed: false, maxOccupants: 2 };
const passport = { monthlyIncome: 9000, creditScore: 700, pets: { cats: 0, dogs: 0 }, smoker: false, occupants: 1 };

test('meetsStandards passes a qualified renter', () => {
  assert.deepEqual(meetsStandards(passport, standards, 3000), { meets: true, reasons: [] });
});

test('meetsStandards fails income at 2.9x when 3x required', () => {
  const r = meetsStandards({ ...passport, monthlyIncome: 8700 }, standards, 3000);
  assert.equal(r.meets, false);
  assert.match(r.reasons[0], /income/i);
});

test('meetsStandards: subsidy holder with other proof skips credit (SB 267)', () => {
  const r = meetsStandards({ ...passport, creditScore: 500, subsidy: true, altProofOfPayment: true }, standards, 3000);
  assert.equal(r.meets, true);
  const r2 = meetsStandards({ ...passport, creditScore: 500 }, standards, 3000);
  assert.equal(r2.meets, false);
});

test('meetsStandards: subsidy counts toward income for the rent the renter pays', () => {
  // voucher pays 2000 of 3000; renter's share is 1000, income 3000 = 3x share
  const r = meetsStandards({ ...passport, monthlyIncome: 3000, subsidy: true, subsidyAmount: 2000 }, standards, 3000);
  assert.equal(r.meets, true);
});

test('meetsStandards checks dogs, smoking and occupants', () => {
  const r = meetsStandards({ ...passport, pets: { cats: 0, dogs: 1 }, smoker: true, occupants: 3 }, standards, 3000);
  assert.equal(r.reasons.length, 3);
});

test('considerableRecords keeps only adult, unsealed convictions', () => {
  const records = [
    { offense: 'A', year: 2019, outcome: 'conviction' },
    { offense: 'B', year: 2020, outcome: 'arrest' },
    { offense: 'C', year: 2018, outcome: 'diversion' },
    { offense: 'D', year: 2017, outcome: 'dismissed' },
    { offense: 'E', year: 2016, outcome: 'conviction', sealed: true },
    { offense: 'F', year: 2015, outcome: 'conviction', juvenile: true },
    { offense: 'G', year: 2014, outcome: 'conviction', expunged: true },
  ];
  assert.deepEqual(considerableRecords(records).map((r) => r.offense), ['A']);
  assert.deepEqual(considerableRecords([]), []);
});

test('adverse action notice has the legally required parts', () => {
  const text = adverseActionNotice({ renterName: 'Sam', address: '1 Main St', bureau: { name: 'TransUnion', phone: '800-916-8800', site: 'transunion.com' }, reasons: ['Credit score below standard'] });
  assert.match(text, /TransUnion/);
  assert.match(text, /did not make this decision/);
  assert.match(text, /60 days/);
  assert.match(text, /dispute/i);
  assert.match(text, /Credit score below standard/);
});
