// Fictional applicants so a landlord can try the review flow. They apply to the sample listing the
// demo landlord manages (pa-102).
const shared = (o) => ({
  identityVerified: true, incomeVerified: true, bureau: 'Demo Screening Bureau', subsidy: false,
  subsidyAmount: 0, altProofOfPayment: false, pets: { cats: 0, dogs: 0 }, smoker: false, optional: {}, ...o,
});

export const DEMO_APPLICATIONS = [
  { id: 'demo-a1', listingId: 'pa-102', mine: false, receivedAt: '2026-12-10T09:12:00Z', status: 'submitted', consent: false,
    shared: shared({ name: 'Jordan M.', monthlyIncome: 11200, creditScore: 742, occupants: 1, moveIn: '2027-01-01', optional: { employer: 'Software engineer', schedule: 'Early riser', wfh: 'Works from home twice a week' } }),
    demoRecords: [] },
  { id: 'demo-a2', listingId: 'pa-102', mine: false, receivedAt: '2026-12-10T14:40:00Z', status: 'submitted', consent: false,
    shared: shared({ name: 'Riley K.', monthlyIncome: 4300, creditScore: 0, occupants: 2, moveIn: '2027-01-15', subsidy: true, subsidyAmount: 2400, altProofOfPayment: true, pets: { cats: 1, dogs: 0 } }),
    demoRecords: [
      { offense: 'Petty theft', year: 2012, outcome: 'arrest' },
      { offense: 'Trespass', year: 2009, outcome: 'conviction', juvenile: true },
    ] },
  { id: 'demo-a3', listingId: 'pa-102', mine: false, receivedAt: '2026-12-11T08:05:00Z', status: 'submitted', consent: false,
    shared: shared({ name: 'Sam P.', monthlyIncome: 9800, creditScore: 688, occupants: 1, moveIn: '2027-01-01', optional: { about: 'Postdoc, quiet, likes to cook.' } }),
    demoRecords: [
      { offense: 'DUI', year: 2016, outcome: 'conviction' },
      { offense: 'Disorderly conduct', year: 2014, outcome: 'conviction', sealed: true },
    ] },
  { id: 'demo-a4', listingId: 'pa-102', mine: false, receivedAt: '2026-12-12T17:30:00Z', status: 'submitted', consent: false,
    shared: shared({ name: 'Alex T.', monthlyIncome: 7900, creditScore: 611, occupants: 1, moveIn: '2027-02-01' }),
    demoRecords: [] },
];
