# Lintel: legal checklist before launch

Lintel's prototype builds California and Palo Alto rules into the product (see
`docs/superpowers/specs/2026-12-13-lintel-rental-app-design.md`). Those rules are a best reading,
**not legal advice**. Take this list to a California real-estate / fair-housing lawyer before any real
renter or landlord uses the app. Items marked **Blocker** must be resolved before launch.

## Business and licensing

- [ ] **Blocker: broker license.** Taking a commission for placing tenants is real-estate brokerage
      (Bus. & Prof. Code 10131(b)). Either get a California DRE broker license, or have a licensed
      broker of record collect placement fees. Show the DRE license number in the app and on invoices.
- [ ] Confirm the commission is charged only to the landlord, and that nothing obliges a landlord to
      pass it on to renters.
- [ ] Form an entity (LLC or corporation) so personal assets are separate; get general liability and
      errors & omissions insurance. Ask about tech E&O and cyber coverage too.
- [ ] Terms of service and privacy policy written for this product (landlord terms must include the
      commitments in `js/landlord.js` `ATTESTATIONS`).
- [ ] **Your employer.** As an intern, check your offer letter / proprietary information agreement for
      moonlighting and invention-assignment terms. Build only on your own time and your own computer,
      and keep it unrelated to your employer's business (Cal. Labor Code 2870).

## Fair housing

- [ ] Review the protected-trait list (`js/rules/fairHousing.js`) and the listing-language rules.
- [ ] Confirm the roommate exception (shared living space) if private-room listings may state a
      sex preference; the prototype flags it either way.
- [ ] Confirm Lintel's 3× income cap and the "order received" rule are lawful policies for a platform.
- [ ] Review the "What we never ask" copy and the accommodation guidance for assistance animals.
- [ ] Never collect race. If fair-housing monitoring data is wanted later, design it with counsel:
      voluntary, stored separately, never visible to landlords, reported only in aggregate.

## Screening

- [ ] **Blocker:** contract with a licensed consumer reporting agency for credit and background
      reports; agree on permissible purpose, consent language and dispute handling (FCRA, CCRAA, ICRAA).
- [ ] Confirm the adverse action notice text (`js/rules/screening.js`) meets FCRA and Civ. Code 1785.20.
- [ ] Confirm the reusable screening report model (Civ. Code 1950.1) and that the screening fee cap
      in `js/rules/money.js` (`APPLICATION_FEE_CAP`, Civ. Code 1950.6) is this year's figure.
- [ ] Confirm fair-chance housing compliance: excluded record types, individualized assessment
      fields, the 7-day response window (Lintel's default) and the notice wording.
- [ ] Confirm SB 267 handling for renters with rent subsidies.

## Money

- [ ] Confirm the deposit cap and small-landlord definition (AB 12).
- [ ] If Lintel ever holds deposits or rent, check money-transmitter and trust-account rules first.
      (The prototype holds no money.)

## Palo Alto and nearby cities

- [ ] Confirm which properties must offer a one-year lease and register in Palo Alto's rental
      registry, and adjust the landlord commitments to match.
- [ ] Check Menlo Park, Mountain View (rent stabilization, CSFRA), East Palo Alto (rent stabilization)
      and Los Altos rules before taking listings there.
- [ ] Confirm the statewide Tenant Protection Act (AB 1482) terms in the lease template.

## Listings from other sites

- [ ] Keep the "paste a link" model: no scraping or copying of Facebook Marketplace or Craigslist
      content (both prohibit it and have sued over it). Review with counsel before adding any import.
- [ ] Add a takedown process for content reported by its owner.

## Privacy and security

- [ ] CCPA/CPRA: privacy notice, sensitive personal information handling (ID, SSN, credit),
      data retention and deletion, and California's data broker rules if any data is shared.
- [ ] ID images and SSNs only with the identity/screening providers, never stored by Lintel if
      avoidable. Encrypt everything else at rest. Plan breach notification (Civ. Code 1798.82).
- [ ] Map tiles: OpenStreetMap's public tile servers aren't for production traffic. Use a paid
      tile provider at launch.
- [ ] Stripe Identity: accept Stripe's terms for identity verification, disclose it in the privacy
      policy, and get consent for the selfie match (biometric data). Lintel stores only the result,
      never ID images or numbers.
- [ ] Data retention: decide how long to keep applications, screening results, messages and adverse
      action notices (keep notices and screening records at least as long as FCRA and fair-housing
      claims can be brought), and delete the rest on schedule. Add account deletion.
- [ ] Photos and profiles: listing photos and avatars are public in Supabase Storage. Remove EXIF
      location data (the app re-encodes uploads, which strips it) and add reporting and takedown for
      photos and profiles.
- [ ] Messages: tell users that landlord messages are checked for questions about protected traits,
      and keep reported conversations for review.

## Before switching on live features

- [ ] **Ownership per property.** Owner verification is per landlord account today. At launch, verify
      ownership or management authority for each property before its listing goes live.
- [ ] **Commission billing.** Don't add the database webhook that calls `commission-invoice` until the
      broker license or broker of record is in place, and the invoice shows the license number.
- [ ] **Real checks.** Set `app_settings.demo_checks` to false only after a screening company is under
      contract, its permissible-purpose and adverse-action requirements are met, and the bureau
      details in `app_settings` are its real contact details.
