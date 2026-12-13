// What Lintel enforces, in plain language. Not legal advice.
import { h, money } from '../ui.js';
import { PROTECTED_TRAITS } from '../rules/fairHousing.js';
import { APPLICATION_FEE_CAP, DEFAULT_COMMISSION_RATE } from '../rules/money.js';

export function render(root, ctx) {
  const sec = (title, ...items) => [h('h2', { style: 'margin-top:40px' }, title), h('ul', { style: 'padding-left:20px' }, ...items.map((t) => h('li', { style: 'margin-top:8px' }, t)))];
  const traits = [h('h2', { style: 'margin-top:40px' }, 'What landlords can never consider'),
    h('p', { style: 'margin-top:8px' }, 'Under the federal Fair Housing Act and California law, Lintel never asks for, shows or filters by any of these:'),
    h('ul', { class: 'traits' }, ...PROTECTED_TRAITS.map((t) => h('li', {}, t))),
    h('p', { style: 'margin-top:12px' }, 'Listings are checked for wording that states a preference on any of these and can’t be published until it’s rewritten. Landlord messages are checked too: questions like “do you have kids?”, “where are you from?” or “are you on Section 8?” aren’t sent.')];
  root.append(h('article', { class: 'page narrow' },
    h('h1', {}, 'Fair housing and the law'),
    h('p', { class: 'muted', style: 'margin-top:12px' }, 'Lintel is built so landlords choose tenants on fair, published standards, and renters know what’s checked and who sees what. This page explains the rules the app enforces. It isn’t legal advice.'),
    h('div', { class: 'note warn', style: 'margin-top:24px' }, h('p', {}, ctx.api.mode === 'demo'
      ? 'You’re using the demo. Its checks are simulated, and these rules haven’t yet been reviewed by a lawyer.'
      : 'Checks marked as demo are simulated until a screening company is connected. These rules haven’t yet been reviewed by a lawyer.')),
    ...traits,
    ...sec('Housing vouchers',
      'Every listing accepts Section 8 and other rent assistance. Refusing them is illegal in California.',
      'A renter with a subsidy is measured against the part of rent they pay, and may show other proof of payment instead of a credit score.'),
    ...sec('Screening',
      'Landlords publish their standards before anyone applies, and every applicant is measured against the same standards.',
      'Applications are considered in the order received. A landlord can’t give a later applicant a conditional yes while an earlier one who meets the standards is waiting.',
      `Renters share one screening report with every landlord on Lintel. Any application fee is capped by California law (${money(APPLICATION_FEE_CAP)} this year).`,
      'A denial can cite only an unmet published standard, an assessed record, or that the home went to an earlier applicant. The renter always gets the reasons in writing, with the screening bureau’s contact details and their right to a free copy of their report and to dispute it.'),
    ...sec('Background checks',
      'Only after a conditional yes, and only with the renter’s consent.',
      'Arrests that didn’t lead to a conviction, and diverted, dismissed, sealed, expunged and juvenile records, are removed before the landlord sees anything.',
      'If a record remains, the landlord must complete an individualized assessment, and the renter gets 7 days to respond before any denial.'),
    ...sec('Money',
      'Security deposits are limited to one month’s rent (two for small landlords), as California law requires.',
      `Lintel’s fee is ${Math.round(DEFAULT_COMMISSION_RATE * 100)}% of the first month’s rent, paid by the landlord when a lease is signed. Renters pay Lintel nothing.`),
    ...sec('Listings from other sites',
      'Lintel doesn’t scrape Facebook Marketplace, Craigslist or anyone else. People can paste a link and type the basics; these show as Unverified, link back to the original and carry a scam warning.'),
    ...sec('Your data',
      'Renters choose which lifestyle details landlords see. ID images and numbers are never stored by Lintel or shown to landlords.',
      ctx.api.mode === 'demo' ? 'In the demo, everything stays in your browser. Logging out deletes it.' : 'You can delete your account and data at any time by contacting us.'),
    h('h2', { style: 'margin-top:40px' }, 'Report a problem'),
    h('p', { style: 'margin-top:8px' }, 'Use Report on any listing or profile. If a landlord asks about a protected trait or refuses a voucher, you can also contact the California Civil Rights Department or HUD.')));
}
