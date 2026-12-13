// Listing-language checker. California Gov. Code 12955(c) and the federal Fair Housing Act make it
// unlawful to publish a listing that states a preference or limit based on a protected trait.
// This catches common phrasings; it is a guard rail, not a substitute for legal review.

export const PROTECTED_TRAITS = [
  'Race or color',
  'Religion',
  'Sex, gender, gender identity or expression',
  'Sexual orientation',
  'Marital status',
  'National origin or ancestry',
  'Familial status (children, pregnancy)',
  'Source of income, including housing vouchers',
  'Disability (physical or mental)',
  'Veteran or military status',
  'Genetic information',
  'Age',
  'Citizenship or immigration status',
  'Primary language',
];

import { LISTING_RULES, toJsRegex } from './fairHousingRules.js';

const RULES = LISTING_RULES.map((r) => ({ ...r, re: toJsRegex(r.phrase) }));

export function checkListingText(text) {
  if (!text) return [];
  const found = [];
  for (const rule of RULES) {
    const m = text.match(rule.re);
    if (!m) continue;
    if (found.some((f) => f.trait === rule.trait)) continue;
    found.push({ phrase: m[0], trait: rule.trait, why: rule.why });
  }
  return found;
}
