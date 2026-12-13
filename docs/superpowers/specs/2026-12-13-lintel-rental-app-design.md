# Lintel: a two-way vetted rental marketplace (Palo Alto pilot)

Status: approved by Cyrus on 2026-12-13 ("Run it!"). Working name "Lintel" is Claude's call.

## Intent

Renting around Palo Alto is hard, especially for newcomers such as interns. Lintel is a rental
marketplace where **both sides are vetted**: renters build one reusable profile (ID, credit, income,
household, lifestyle) and apply with one tap; landlords prove who they are and that they own the unit.
Listings found elsewhere can be added but stay marked **Unverified**. Lintel earns a commission: a
percentage of the first month's rent, charged to the landlord when a lease is signed in the app.

It must be legal in California and Palo Alto by design, so that the founder is not exposed to
fair-housing, credit-reporting or licensing claims.

## Goals

- Renter: a "Renter Passport" filled in once; one-tap apply; clear status of each application.
- Landlord: identity and ownership check; listing form; screening standards set before anyone
  applies; applicants shown in the order received, with "meets your standards" marked.
- Search with many filters, list and map views.
- Verified vs Unverified badges; unverified listings come only from links people paste in.
- Legal guard rails built into the flows, not left to the user's good intentions.

## Non-goals (this prototype)

- Real ID, credit, income or criminal checks. They are simulated and labeled **Demo**; the code
  marks the seam where a licensed provider (e.g. TransUnion SmartMove, Persona/Stripe Identity,
  Plaid) plugs in.
- Real payments, real accounts or a backend. Data lives in the browser (localStorage) and sample
  listings are fictional.
- Automatic scraping of Facebook Marketplace or Craigslist.

## Anti-goals (would make it a failure even if it works)

- Anything that lets a landlord see or filter on a protected trait, or that invites a renter to
  disclose one.
- Listing language that states a preference on a protected trait going out unflagged.
- A renter paying more than once for the same screening, or paying when no unit is available.

## Legal rules the product enforces (California + Palo Alto)

These are the rules as Claude understands them; a California housing lawyer must confirm them before
launch (see `lintel/LEGAL-CHECKLIST.md`).

1. **Protected traits are never asked.** Federal Fair Housing Act and California FEHA/Unruh
   (Gov. Code 12955; Civ. Code 51, 1940.3): race, color, religion, sex, gender, gender identity and
   expression, sexual orientation, marital status, national origin, ancestry, familial status
   (children), source of income (incl. Section 8 vouchers), disability, veteran or military status,
   genetic information, age, citizenship, immigration status, primary language. The renter profile
   shows a "What we never ask, and why" panel. Race is not collected at all.
2. **Number of occupants** is asked (occupancy limits are lawful); who they are (children, spouse) is not.
3. **Every listing accepts housing vouchers** (source of income is protected), so there is no
   "accepts vouchers" filter; listings state it. Renters with a rent subsidy may offer other proof of
   ability to pay instead of credit history (SB 267, 2025); the landlord's standards screen shows this.
4. **Listing language checker** (Gov. Code 12955(c)): phrases such as "no kids", "no Section 8",
   "adults only", "perfect for a single professional", "Christian home", "English speakers only",
   "no wheelchairs", "must be a citizen" are flagged and block publishing until rewritten.
5. **Criminal history** (California Civil Rights Council fair-chance housing regulations): checked
   only after a conditional approval and with the renter's consent; never arrests without
   conviction, diversion, sealed, dismissed, expunged or juvenile records; a record triggers an
   individualized assessment form (nature, time passed, evidence of rehabilitation) and the renter
   gets notice and 7 days (Claude's default) to give mitigating information before any denial.
6. **Credit reports** come only from a licensed bureau. Denials based on a report generate an
   adverse action notice (FCRA, Civ. Code 1785.20): the bureau's name and contact, that the bureau
   did not make the decision, the right to a free copy within 60 days and to dispute.
7. **Screening fee**: one reusable report per renter (Civ. Code 1950.1, reusable reports); landlords
   on Lintel agree not to charge a second fee. Fees are shown capped at the Civ. Code 1950.6 limit
   and are never charged for a unit that isn't available (AB 2493, 2024).
8. **Applications are considered in the order received** (AB 2493); the dashboard sorts by time
   received and does not allow re-sorting by anything else for the decision queue.
9. **Security deposit** at most one month's rent (AB 12, 2024); two months only for a small
   landlord exemption the landlord must attest to. The listing form enforces this.
10. **Palo Alto**: landlords attest they offer a one-year lease where the city's rental housing
    rules require it, and that they're registered in the city's rental registry where required.
    (Confirm exact scope with counsel.)
11. **Commission** is charged to the landlord, never to the renter. Taking a commission for placing
    tenants needs a California DRE broker license (Bus. & Prof. Code 10131(b)); until the founder is
    licensed, commissions flow through a licensed broker of record. The app shows this disclosure.
12. **No scraping.** Unverified listings come only from a link a person pastes plus details they type
    in; the listing links back to the original and carries a scam warning. A landlord can claim it by
    verifying.
13. **Privacy**: no real SSNs or ID images in the prototype. A privacy notice lists what each field is
    for and who sees it (CCPA/CPRA style), and the renter can delete their data.

## Design as the user meets it

- **Home**: two doors, "I'm looking for a place" and "I'm renting out a place".
- **Search** (renter): list + map (Leaflet/OpenStreetMap, list-only if it fails to load). Filters:
  price, beds, baths, min size, entire place vs private room, available by date, lease length, cats,
  dogs (and size), laundry in unit, parking, EV charging, AC, dishwasher, utilities included,
  furnished, step-free/elevator, max deposit, distance to a place (Caltrain stations, Stanford,
  Tesla Deer Creek, downtown Palo Alto) with bike/transit estimate, verified-only switch, minimum
  landlord rating. Sort by price, newest, distance.
- **Listing page**: photos (illustrations), details, landlord's screening standards, deposit and fee,
  badges, fair-housing statement, Apply (verified) or "View original listing" (unverified).
- **Renter Passport**: steps — identity, credit (reusable 30 days), income, household (occupants,
  move-in date, budget, pets, smoking), lifestyle (quiet/social, works from home, schedule, guests,
  about me). Each field shows who sees it: "Always shared when you apply", "Share if you choose"
  (toggle), or "Only you". Profile completion meter.
- **Applications** (renter): status timeline Submitted → Meets standards → Conditional approval →
  Background check (consent) → Approved → Lease signed; or Denied with the notice.
- **Add a listing you found**: paste a Facebook/Craigslist link, type the basics → Unverified card.
- **Landlord**: verify (ID + proof of ownership, demo), create listing with the language checker and
  deposit/fee limits, set standards (income multiple, min credit score) before publishing; applicant
  queue in order received showing only shared fields; conditional approve → background check →
  individualized assessment if needed → approve (lease e-sign with a California template, demo) or
  deny (auto notice). Commission preview at lease signing.
- **Legal & fair housing page**: what Lintel does and doesn't do, and why.

## Approaches considered

- **Static prototype with simulated checks (picked).** Clickable today, hostable on GitHub Pages, no
  cost, no real personal data at risk. Real checks need partner contracts anyway.
- Full-stack app with real integrations: needs paid provider accounts, a broker of record and legal
  review first; too early.
- Slides/mockups only: can't feel the one-tap flow or test the filters.

## Builder's calls

- Vanilla HTML/CSS/ES modules in `lintel/`, no build step, like the rest of the repo. Pure rule
  logic (filters, criteria matching, language checker, deposit/fee limits) lives in modules with
  Node tests (`node --test lintel/tests`).
- Commission rate shown as a setting, default 8% of first month's rent (Claude's placeholder).
