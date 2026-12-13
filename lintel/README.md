# Lintel

Prototype of a rental marketplace for Palo Alto where renters and landlords are both verified.
Renters fill in one profile and apply with one tap; landlords verify identity and ownership, publish
screening standards up front, and review applicants in the order received. Listings found on other
sites can be added by link and stay Unverified. Lintel's fee is a percentage of the first month's rent,
paid by the landlord.

Everything runs in the browser. ID, credit, income and background checks are simulated and labeled
"demo"; listings and applicants are fictional.

## Run

Static files, no build step. From the repository root:

```sh
python3 -m http.server 8000
```

Open http://localhost:8000/lintel/. Use "Switch to landlord" in the top bar to see the other side;
the sample listing "Professorville 1BR with garden" has four demo applicants to review.

## Test

```sh
cd lintel && npm test
```

The legal rules live in small modules with tests: `js/rules/` (fair-housing wording, deposit and fee
limits, screening standards, criminal-record filtering, adverse action notices),
`js/applicationFlow.js` (the order of conditional yes, consent, background check and decision) and
`js/landlord.js` (publishing, denial reasons, queue order).

## Before launch

See [LEGAL-CHECKLIST.md](LEGAL-CHECKLIST.md). The blockers are a broker license (or broker of record)
for the commission and a contract with a licensed screening company.

Leaflet 1.9.4 is bundled in `vendor/leaflet` (BSD-2-Clause, see its LICENSE).
