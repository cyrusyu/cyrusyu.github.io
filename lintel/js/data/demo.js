// Fictional people for demo mode only. Live mode never shows them.
export const ME = 'me';

export const HOSTS = [
  { id: 'host-maya', displayName: 'Maya R.', city: 'Palo Alto', about: 'I rent out two units I’ve owned since 2015. I answer within a day.', createdAt: '2019-04-02T00:00:00Z' },
  { id: 'host-dan', displayName: 'Dan O.', city: 'Menlo Park', about: 'Small property manager. Repairs within 48 hours, always.', createdAt: '2020-08-15T00:00:00Z' },
  { id: 'host-priya', displayName: 'Priya S.', city: 'Mountain View', about: 'Engineer and part-time landlord. Quiet buildings, fair rents.', createdAt: '2021-01-20T00:00:00Z' },
  { id: 'host-tom', displayName: 'Tom W.', city: 'Los Altos', about: 'Retired teacher renting the cottage and duplex we own.', createdAt: '2018-06-10T00:00:00Z' },
].map((p) => ({ ...p, avatarUrl: '', identityVerified: true, ownerVerified: true }));

export const DEMO_RENTERS = [
  { id: 'renter-jordan', displayName: 'Jordan M.' },
  { id: 'renter-riley', displayName: 'Riley K.' },
  { id: 'renter-sam', displayName: 'Sam P.' },
  { id: 'renter-alex', displayName: 'Alex T.' },
  { id: 'renter-noor', displayName: 'Noor A.' },
  { id: 'renter-ben', displayName: 'Ben C.' },
].map((p) => ({ ...p, about: '', city: '', avatarUrl: '', identityVerified: true, ownerVerified: false, createdAt: '2025-09-01T00:00:00Z' }));

export const SEED_REVIEWS = [
  { landlordId: 'host-maya', renterId: 'renter-noor', stars: 5, body: 'Maya fixed a leak the same afternoon. The deposit came back in full within a week.', createdAt: '2026-06-02T00:00:00Z' },
  { landlordId: 'host-maya', renterId: 'renter-ben', stars: 5, body: 'Clear lease, no surprise fees, and she gave plenty of notice before visits.', createdAt: '2025-11-19T00:00:00Z' },
  { landlordId: 'host-dan', renterId: 'renter-noor', stars: 4, body: 'Responsive and fair. Laundry room is a bit dated.', createdAt: '2026-03-08T00:00:00Z' },
  { landlordId: 'host-priya', renterId: 'renter-ben', stars: 5, body: 'Easy move-in, quiet building, and the EV charger actually works.', createdAt: '2026-08-21T00:00:00Z' },
  { landlordId: 'host-maya', renterId: 'renter-jordan', stars: 4, body: 'Good communication. Street parking can be tight on weekends.', createdAt: '2025-05-12T00:00:00Z' },
  { landlordId: 'host-dan', renterId: 'renter-ben', stars: 5, body: 'Dan sent the lease a day after approval and walked me through every page.', createdAt: '2025-12-04T00:00:00Z' },
  { landlordId: 'host-priya', renterId: 'renter-sam', stars: 4, body: 'Fair and quick to respond. The building is quiet after 10.', createdAt: '2026-02-14T00:00:00Z' },
  { landlordId: 'host-tom', renterId: 'renter-noor', stars: 5, body: 'Tom and his wife are kind and keep the garden lovely.', createdAt: '2026-01-30T00:00:00Z' },
];

export const DEMO_HOST_REPLY = 'Thanks for reaching out! (This is a demo landlord, so this reply is automatic. In live mode the landlord answers you here.)';

export const SEED_MESSAGES = [
  { renterId: 'renter-jordan', body: 'Hi! I applied this morning. Could I see the place Saturday afternoon?', at: '2026-12-10T09:30:00Z' },
];
