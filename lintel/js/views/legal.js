import { h, money } from '../ui.js';
import { PROTECTED_TRAITS } from '../rules/fairHousing.js';
import { APPLICATION_FEE_CAP } from '../rules/money.js';

export function render(root) {
  const sec = (title, ...items) => [h('h2', {}, title), h('ul', {}, ...items.map((t) => h('li', {}, t)))];
  root.append(h('article', { class: 'legal', style: 'max-width:820px' },
    h('h1', {}, 'Fair housing and how Lintel follows the law'),
    h('p', { class: 'muted' }, 'Lintel is built so that landlords choose tenants on fair, published standards, and renters know what is checked and who sees what. This page explains the rules the app enforces. It is not legal advice.'),
    h('div', { class: 'callout warn' }, h('p', {}, 'This is a prototype. Its checks are simulated, and its rules have not yet been reviewed by a lawyer.')),
    ...sec('What landlords can never consider',
      'Under the federal Fair Housing Act and California law, Lintel never asks for, shows or filters by:',
      PROTECTED_TRAITS.join(', ') + '.',
      'Listings are scanned for wording that states a preference on any of these, and can’t be published until it’s rewritten.'),
    ...sec('Housing vouchers',
      'Every listing accepts Section 8 and other rent assistance. Refusing them is illegal in California.',
      'A renter with a subsidy is measured against the part of rent they pay, and may show other proof of payment instead of a credit score.'),
    ...sec('Screening',
      'Landlords publish their standards before anyone applies, and every applicant is measured against the same standards.',
      'Applications are considered in the order received. A landlord can’t move a later applicant ahead of an earlier one who meets the standards.',
      `Renters buy one screening report and reuse it with every landlord on Lintel. Landlords here charge no second fee. Fees elsewhere are capped by California law (${money(APPLICATION_FEE_CAP)} this year).`,
      'A denial can cite only unmet published standards, an assessed record, or that the home went to an earlier applicant. The renter always gets the reasons in writing, with the screening bureau’s contact details and their right to a free copy of their report and to dispute it.'),
    ...sec('Background checks',
      'Only after a conditional yes, and only with the renter’s consent.',
      'Arrests that didn’t lead to a conviction, diversion, dismissed, sealed, expunged and juvenile records are removed before the landlord sees anything.',
      'If a record remains, the landlord must complete an individualized assessment, and the renter gets 7 days to send information before any decision.'),
    ...sec('Money',
      'Security deposits are limited to one month’s rent (two for small landlords), as California law requires.',
      'Lintel’s fee is a percentage of the first month’s rent, paid by the landlord when a lease is signed. Renters pay Lintel nothing.'),
    ...sec('Listings from other sites',
      'Lintel doesn’t scrape Facebook Marketplace, Craigslist or anyone else. People can paste a link and type the basics; these show as Unverified, link back to the original, and carry a scam warning.'),
    ...sec('Your data',
      'Renters choose which lifestyle details landlords see. ID images and numbers are never shown to landlords.',
      'In this prototype everything stays in your browser, and you can delete it from your renter profile.'),
    h('h2', {}, 'Report a problem'),
    h('p', {}, 'If a landlord asks about a protected trait or refuses a voucher, you can also contact the California Civil Rights Department or HUD.'),
  ));
}
