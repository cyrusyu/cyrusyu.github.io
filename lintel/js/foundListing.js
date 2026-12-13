// A listing someone found on another site. We never fetch or copy the other site: the person gives
// us the link and types the basics, and the listing stays Unverified with a link back.

export const CITY_CENTERS = {
  'Palo Alto': [37.4419, -122.1430], 'Menlo Park': [37.4530, -122.1817], 'Mountain View': [37.3861, -122.0839],
  'Los Altos': [37.3852, -122.1141], 'East Palo Alto': [37.4688, -122.1411], 'Stanford': [37.4241, -122.1661],
};
export const FOUND_CITIES = Object.keys(CITY_CENTERS);

export function sourceOf(host) {
  if (/(^|\.)facebook\.com$/.test(host)) return 'facebook';
  if (/(^|\.)craigslist\.org$/.test(host)) return 'craigslist';
  return 'other';
}

export function buildFoundListing(form, now = new Date()) {
  const errors = [];
  let url = null;
  try { url = new URL(String(form.url || '').trim()); } catch { /* handled below */ }
  if (!url || url.protocol !== 'https:') errors.push('Paste the full link, starting with https://');
  const title = String(form.title || '').trim();
  if (!title) errors.push('Add a short title, like “1BR near Cal Ave”.');
  const rent = Number(form.rent);
  if (!(rent > 0)) errors.push('Enter the monthly rent shown in the listing.');
  if (errors.length) return { errors, listing: null };

  const [lat, lng] = CITY_CENTERS[form.city] || CITY_CENTERS['Palo Alto'];
  const beds = Number(form.beds) || 0;
  return {
    errors,
    listing: {
      id: `found-${now.getTime().toString(36)}`, verified: false, source: sourceOf(url.hostname), sourceUrl: url.href,
      title, address: `${form.city || 'Palo Alto'} (exact address not given)`, city: form.city || 'Palo Alto', lat, lng,
      rent, deposit: rent, appFee: 0, beds, baths: 1, sqft: Number(form.sqft) || 0, type: form.type === 'room' ? 'room' : 'entire',
      availableFrom: form.availableFrom || now.toISOString().slice(0, 10), leaseMonths: [12], cats: false, dogs: 'none',
      laundry: 'none', parking: false, ev: false, ac: false, dishwasher: false, utilitiesIncluded: false, furnished: false,
      stepFree: false, rating: null, standards: null, postedAt: now.toISOString().slice(0, 10), palette: ['#dddddd', '#888888'],
      description: 'Added by a Lintel user from another site. Details are as they typed them; check everything on the original listing.',
      addedByMe: true,
    },
  };
}
