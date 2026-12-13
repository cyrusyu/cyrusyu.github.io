// Screening rules: landlords set standards before anyone applies, and every applicant is measured
// against the same standards.

export function meetsStandards(passport, standards, rent) {
  const reasons = [];
  const subsidy = passport.subsidy ? Number(passport.subsidyAmount) || 0 : 0;
  const share = Math.max(rent - subsidy, 0); // income is measured against the rent the renter pays
  if (standards.incomeMultiple && passport.monthlyIncome < share * standards.incomeMultiple) {
    reasons.push(`Monthly income is below ${standards.incomeMultiple}× the renter’s share of rent.`);
  }
  // SB 267 (2025): a renter with a government rent subsidy may offer other proof of ability to pay
  // (such as bank statements) instead of credit history.
  const creditWaived = passport.subsidy && passport.altProofOfPayment;
  if (standards.minCredit && !creditWaived && !(passport.creditScore >= standards.minCredit)) {
    reasons.push(`Credit score is below ${standards.minCredit}.`);
  }
  const pets = passport.pets || {};
  if (pets.dogs > 0 && !standards.petsAllowed?.dogs) reasons.push('Dogs are not allowed in this unit (assistance animals are not pets and are always allowed).');
  if (pets.cats > 0 && !standards.petsAllowed?.cats) reasons.push('Cats are not allowed in this unit (assistance animals are not pets and are always allowed).');
  if (passport.smoker && !standards.smokingAllowed) reasons.push('Smoking is not allowed in this unit.');
  if (standards.maxOccupants && passport.occupants > standards.maxOccupants) reasons.push(`More than ${standards.maxOccupants} occupants.`);
  return { meets: reasons.length === 0, reasons };
}

// California's fair-chance housing rules bar considering arrests that did not lead to conviction,
// diversion, dismissed, sealed, expunged or juvenile records.
export function considerableRecords(records) {
  return (records || []).filter((r) => r.outcome === 'conviction' && !r.sealed && !r.juvenile && !r.expunged);
}

export const RESPONSE_DAYS = 7; // time a renter gets to send mitigating information (Lintel default)

export function adverseActionNotice({ renterName, address, bureau, reasons, date = new Date() }) {
  const day = date.toISOString().slice(0, 10);
  return [
    `Notice of adverse action — ${day}`,
    '',
    `Dear ${renterName},`,
    '',
    `Your application for ${address} was not approved.`,
    '',
    'Reasons:',
    ...reasons.map((r) => `• ${r}`),
    '',
    `This decision was based in whole or in part on information in a consumer report from ${bureau.name} (${bureau.phone}, ${bureau.site}).`,
    `${bureau.name} did not make this decision and cannot tell you why it was made.`,
    '',
    `You have the right to a free copy of your report from ${bureau.name} if you ask within 60 days of this notice,`,
    'and the right to dispute the accuracy or completeness of anything in it with the bureau.',
    '',
    'Sent through Lintel on behalf of the landlord. (Fair Credit Reporting Act; California Civil Code 1785.20.)',
  ].join('\n');
}
