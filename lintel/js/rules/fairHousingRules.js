// Fair-housing rules as plain data, shared by the browser (fairHousing.js, messages.js) and the
// database (scripts/gen-sql-rules.mjs writes supabase/generated/fair_housing_rules.sql).
// A phrase is a regex body; spaces match spaces or hyphens, and it must start and end on a word boundary.

export const LISTING_RULES = [
  { phrase: 'no (kids|children|child|babies|toddlers|teens)', trait: 'familial status', why: 'Refusing households with children is familial-status discrimination.' },
  { phrase: '(adults|adult) only', trait: 'familial status', why: 'Adults-only limits exclude families with children.' },
  { phrase: '(no|not for) (families|family)', trait: 'familial status', why: 'Excluding families is familial-status discrimination.' },
  { phrase: '(single|young) (professional|professionals|person|man|woman)', trait: 'familial status', why: 'Describing the ideal tenant as single or young signals a preference on familial status, marital status or age. Describe the unit instead.' },
  { phrase: '(perfect|ideal) for (a )?(single|couple|couples|married)', trait: 'marital status', why: 'Stating who the unit suits by relationship status signals a marital-status preference.' },
  { phrase: '(single|young) (professional|professionals|person)', trait: 'marital status', why: 'Describing the ideal tenant as single signals a marital-status preference.' },
  { phrase: '(married|couples) only', trait: 'marital status', why: 'Limiting to married people is marital-status discrimination.' },
  { phrase: 'no (section 8|section8|vouchers|voucher|housing assistance|hap|subsidy|subsidies)', trait: 'source of income', why: 'In California, refusing housing vouchers is source-of-income discrimination. Every Lintel listing must accept them.' },
  { phrase: '(section 8|vouchers|voucher) not accepted', trait: 'source of income', why: 'In California, refusing housing vouchers is source-of-income discrimination.' },
  { phrase: '(christian|muslim|jewish|catholic|hindu|buddhist|mormon|lds) (home|household|only|family|tenant|tenants|preferred)', trait: 'religion', why: 'Stating a religious preference is religious discrimination.' },
  { phrase: '(no|not) (muslims|christians|jews|atheists)', trait: 'religion', why: 'Excluding a religion is religious discrimination.' },
  { phrase: '(english|spanish|mandarin|chinese) (speakers|speaking) only', trait: 'national origin', why: 'Language requirements act as national-origin and primary-language discrimination.' },
  { phrase: '(must|should) speak english', trait: 'national origin', why: 'Language requirements act as national-origin and primary-language discrimination.' },
  { phrase: 'no (foreigners|immigrants)', trait: 'national origin', why: 'Excluding foreigners or immigrants is national-origin discrimination.' },
  { phrase: 'no (wheelchairs|wheelchair|disabled|handicapped|service animals|emotional support animals|esa)', trait: 'disability', why: 'Refusing people with disabilities, or their assistance animals, is disability discrimination. "No pets" may stay; assistance animals are not pets.' },
  { phrase: '(able bodied|must be able to climb)', trait: 'disability', why: 'Requiring physical ability excludes people with disabilities. Describe the unit (e.g. "3rd floor, no elevator") instead.' },
  { phrase: '(must be|only) (a )?(us )?(citizen|citizens|green card)', trait: 'citizenship / immigration status', why: 'California Civil Code 1940.3 bars landlords from asking about or limiting by citizenship or immigration status.' },
  { phrase: '(male|female|men|women|guys|girls) only', trait: 'sex', why: 'Limiting by sex is sex discrimination (shared-room roommate ads are a narrow exception a lawyer should confirm).' },
  { phrase: 'no (gay|lgbt|lgbtq|trans)', trait: 'sexual orientation / gender identity', why: 'Excluding by sexual orientation or gender identity is discrimination under California law.' },
  { phrase: '(white|black|asian|hispanic|latino|indian) (only|preferred|tenants|neighborhood)', trait: 'race', why: 'Any racial preference in housing is illegal.' },
  { phrase: '(no|not for) (students|seniors|retirees|elderly)', trait: 'age', why: 'Excluding by age group can be age or familial-status discrimination. Describe the unit and the lease terms instead.' },
  { phrase: 'no (veterans|military)', trait: 'military status', why: 'Excluding veterans or service members is discrimination under California law.' },
];

// Questions a landlord may not ask in messages. Checked on every landlord message.
const ASK = 'Landlords can’t ask about this. Ask only about things in your published standards (income, move-in date, household size, pets, smoking).';
export const MESSAGE_RULES = [
  { phrase: '(do|does|will) (you|they|she|he) (have|plan to have|want) (any )?(kids|children|a baby|babies|a family)', trait: 'familial status', why: ASK },
  { phrase: '(are|is) (you|she|your partner|your wife) pregnant', trait: 'familial status', why: ASK },
  { phrase: 'how many (kids|children)', trait: 'familial status', why: ASK },
  { phrase: '(are|is) (you|he|she|they) (married|single|divorced)', trait: 'marital status', why: ASK },
  { phrase: 'where are you (originally |really )?from', trait: 'national origin', why: ASK },
  { phrase: 'what (is|are) your (nationality|ethnicity|ancestry|native language|first language)', trait: 'national origin', why: ASK },
  { phrase: 'what (church|temple|mosque|synagogue|religion|faith)', trait: 'religion', why: ASK },
  { phrase: 'are you (christian|muslim|jewish|hindu|catholic|religious|atheist)', trait: 'religion', why: ASK },
  { phrase: '(do|are|will) you (use|using|on|have|pay with) (section 8|a voucher|vouchers|welfare|government assistance|housing assistance)', trait: 'source of income', why: 'Landlords can’t ask whether you use a voucher or assistance; every Lintel listing accepts them.' },
  { phrase: '(do|does) (you|anyone) have (a|any) (disability|disabilities|medical condition|mental illness|illness)', trait: 'disability', why: ASK },
  { phrase: 'are you (disabled|handicapped)', trait: 'disability', why: ASK },
  { phrase: 'are you (a )?(us |u\\.s\\. )?(citizen|legal resident|immigrant)', trait: 'citizenship / immigration status', why: 'California law bars landlords from asking about citizenship or immigration status.' },
  { phrase: '(your )?(immigration|visa|green card) status', trait: 'citizenship / immigration status', why: 'California law bars landlords from asking about citizenship or immigration status.' },
  { phrase: '(how old are you|what is your age|your date of birth)', trait: 'age', why: ASK },
  { phrase: 'what (is your )?race', trait: 'race', why: ASK },
  { phrase: 'are you (gay|straight|lesbian|bisexual|trans|transgender)', trait: 'sexual orientation / gender identity', why: ASK },
];

export const toJsRegex = (phrase) => new RegExp(`\\b${phrase.replace(/ /g, '[\\s\\-]+')}\\b`, 'i');
export const toPgRegex = (phrase) => `\\y${phrase.replace(/ /g, '[[:space:]-]+')}\\y`;
