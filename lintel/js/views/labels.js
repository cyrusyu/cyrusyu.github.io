// Plain-language labels for what an application shares.
import { money, dateText } from '../ui.js';

export const OPTIONAL_LABELS = { employer: 'Job or school', schedule: 'Daily schedule', social: 'At home', wfh: 'Work from home', guests: 'Guests', about: 'Note to landlords' };

export function sharedRows(s, { viewer = 'renter' } = {}) {
  const chose = viewer === 'renter' ? 'you chose to share' : 'shared by choice';
  const pets = [s.pets?.cats ? `${s.pets.cats} cat${s.pets.cats > 1 ? 's' : ''}` : null, s.pets?.dogs ? `${s.pets.dogs} dog${s.pets.dogs > 1 ? 's' : ''}` : null].filter(Boolean).join(', ') || 'None';
  return [
    ['Name', s.name || 'Not added'],
    ['ID', 'Verified'],
    ['Credit score', s.creditScore ? `${s.creditScore}${s.bureau ? ` (${s.bureau})` : ''}` : 'Not checked'],
    ['Monthly income', s.monthlyIncome ? `${money(s.monthlyIncome)}, verified` : 'Not verified'],
    ['People living there', String(s.occupants || 1)],
    ['Move-in', s.moveIn ? dateText(s.moveIn) : 'Flexible'],
    ['Pets', pets],
    ['Smoking', s.smoker ? 'Yes' : 'No'],
    ...(s.subsidy ? [['Rent subsidy', `${money(s.subsidyAmount)} a month${s.altProofOfPayment ? ', other proof of payment offered' : ''}`]] : []),
    ...Object.entries(s.optional || {}).map(([k, v]) => [`${OPTIONAL_LABELS[k] || k} (${chose})`, v]),
  ];
}
