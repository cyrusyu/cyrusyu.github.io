// Money limits a California listing must respect. Figures need a yearly check by counsel.

// Civil Code 1950.6 caps tenant screening fees; the cap moves with CPI each year (2025 figure).
export const APPLICATION_FEE_CAP = 62.02;

// AB 12 (in force July 1, 2024): deposit at most one month's rent; two months only for a small
// landlord (a natural person or family LLC owning no more than 2 properties with 4 units total).
export function maxDeposit(rent, smallLandlord) {
  return rent * (smallLandlord ? 2 : 1);
}

export function validateMoney({ rent, deposit, appFee, smallLandlord = false }) {
  const errors = [];
  if (!(rent > 0)) errors.push('Enter the monthly rent.');
  else if (deposit > maxDeposit(rent, smallLandlord)) {
    errors.push(smallLandlord
      ? 'California limits the deposit to two months’ rent for small landlords.'
      : 'California limits the deposit to one month’s rent (two only for small landlords).');
  }
  if (appFee > APPLICATION_FEE_CAP) errors.push(`California caps screening fees at $${APPLICATION_FEE_CAP.toFixed(2)}.`);
  return errors;
}

export const DEFAULT_COMMISSION_RATE = 0.08;

// Lintel's fee: a share of the first month's rent, charged to the landlord, never the renter.
export function commission(rent, rate = DEFAULT_COMMISSION_RATE) {
  return Math.round(rent * rate * 100) / 100;
}
