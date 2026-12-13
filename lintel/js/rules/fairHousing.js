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

const W = '[\\s\\-]+'; // words may be split by spaces or hyphens
const rx = (s) => new RegExp(`\\b${s.replace(/ /g, W)}\\b`, 'i');

const RULES = [
  { re: rx('no (kids|children|child|babies|toddlers|teens)'), trait: 'familial status', why: 'Refusing households with children is familial-status discrimination.' },
  { re: rx('(adults|adult) only'), trait: 'familial status', why: 'Adults-only limits exclude families with children.' },
  { re: rx('(no|not for) (families|family)'), trait: 'familial status', why: 'Excluding families is familial-status discrimination.' },
  { re: rx('(single|young) (professional|professionals|person|man|woman)'), trait: 'familial status', why: 'Describing the ideal tenant as single or young signals a preference on familial status, marital status or age. Describe the unit instead.' },
  { re: rx('(perfect|ideal) for (a )?(single|couple|couples|married)'), trait: 'marital status', why: 'Stating who the unit suits by relationship status signals a marital-status preference.' },
  { re: rx('(single|young) (professional|professionals|person)'), trait: 'marital status', why: 'Describing the ideal tenant as single signals a marital-status preference.' },
  { re: rx('(married|couples) only'), trait: 'marital status', why: 'Limiting to married people is marital-status discrimination.' },
  { re: rx('no (section 8|section8|vouchers|voucher|housing assistance|hap|subsidy|subsidies)'), trait: 'source of income', why: 'In California, refusing housing vouchers is source-of-income discrimination. Every Lintel listing must accept them.' },
  { re: rx('(section 8|vouchers|voucher) not accepted'), trait: 'source of income', why: 'In California, refusing housing vouchers is source-of-income discrimination.' },
  { re: rx('(christian|muslim|jewish|catholic|hindu|buddhist|mormon|lds) (home|household|only|family|tenant|tenants|preferred)'), trait: 'religion', why: 'Stating a religious preference is religious discrimination.' },
  { re: rx('(no|not) (muslims|christians|jews|atheists)'), trait: 'religion', why: 'Excluding a religion is religious discrimination.' },
  { re: rx('(english|spanish|mandarin|chinese) (speakers|speaking) only'), trait: 'national origin', why: 'Language requirements act as national-origin and primary-language discrimination.' },
  { re: rx('(must|should) speak english'), trait: 'national origin', why: 'Language requirements act as national-origin and primary-language discrimination.' },
  { re: rx('no (foreigners|immigrants)'), trait: 'national origin', why: 'Excluding foreigners or immigrants is national-origin discrimination.' },
  { re: rx('no (wheelchairs|wheelchair|disabled|handicapped|service animals|emotional support animals|esa)'), trait: 'disability', why: 'Refusing people with disabilities, or their assistance animals, is disability discrimination. "No pets" may stay; assistance animals are not pets.' },
  { re: rx('(able bodied|must be able to climb)'), trait: 'disability', why: 'Requiring physical ability excludes people with disabilities. Describe the unit (e.g. "3rd floor, no elevator") instead.' },
  { re: rx('(must be|only) (a )?(us )?(citizen|citizens|green card)'), trait: 'citizenship / immigration status', why: 'California Civil Code 1940.3 bars landlords from asking about or limiting by citizenship or immigration status.' },
  { re: rx('(male|female|men|women|guys|girls) only'), trait: 'sex', why: 'Limiting by sex is sex discrimination (shared-room roommate ads are a narrow exception a lawyer should confirm).' },
  { re: rx('no (gay|lgbt|lgbtq|trans)'), trait: 'sexual orientation / gender identity', why: 'Excluding by sexual orientation or gender identity is discrimination under California law.' },
  { re: rx('(white|black|asian|hispanic|latino|indian) (only|preferred|tenants|neighborhood)'), trait: 'race', why: 'Any racial preference in housing is illegal.' },
  { re: rx('(no|not for) (students|seniors|retirees|elderly)'), trait: 'age', why: 'Excluding by age group can be age or familial-status discrimination. Describe the unit and the lease terms instead.' },
  { re: rx('no (veterans|military)'), trait: 'military status', why: 'Excluding veterans or service members is discrimination under California law.' },
];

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
