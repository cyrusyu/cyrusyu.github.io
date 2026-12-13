// Pure helpers shared by the edge functions. Kept free of Deno APIs so Node can test them.
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors, ...headers } });

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const usd = (n) => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const pct = (r) => `${+(r * 100).toFixed(2)}%`;

export function invoiceFromLease({ rent, rate, address }) {
  const amountCents = Math.round(rent * rate * 100);
  const where = address ? ` for ${address}` : '';
  return { amountCents, description: `Lintel placement commission: ${pct(rate)} of the first month’s rent (${usd(rent)})${where}` };
}

// California fair-chance rules: a landlord may consider only adult convictions that are not sealed,
// dismissed or expunged. Everything else is dropped before it reaches the database.
export function filterConsiderable(records = []) {
  const kept = records.filter((r) => r.outcome === 'conviction' && !r.sealed && !r.juvenile && !r.expunged);
  return { records: kept.map(({ offense, year, outcome }) => ({ offense, year, outcome })), excluded: records.length - kept.length };
}
