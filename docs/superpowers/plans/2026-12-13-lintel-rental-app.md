# Lintel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A clickable, static prototype of Lintel (two-way vetted rentals, Palo Alto pilot) with California fair-housing, screening and fee rules enforced in code.

**Architecture:** Static site in `lintel/` (served by GitHub Pages at `/lintel/`). Pure rule and search logic in ES modules under `lintel/js/rules/` and `lintel/js/search.js`, tested with `node --test`. Views are plain DOM-rendering modules behind a hash router; state lives in localStorage (`lintel.v1`).

**Tech Stack:** HTML, CSS, vanilla ES modules, Leaflet 1.9.4 from unpkg (optional map), Node 22 built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-13-lintel-rental-app-design.md`

## Global Constraints

- No protected trait is ever asked or shown (spec rule 1). Race is not collected.
- Every listing states it accepts housing vouchers; no voucher filter.
- Deposit ≤ 1× rent; ≤ 2× only with small-landlord attestation.
- Screening fee cap constant `APPLICATION_FEE_CAP = 62.02` (Civ. Code 1950.6, 2025 figure; lawyer to update yearly).
- Commission default 8% of first month's rent, charged to landlord only.
- Simulated checks are labeled "Demo" wherever shown. No real SSN or ID image inputs.
- Applicant queue sorted by time received only.

## Review Focus

- Language checker must catch phrase variants (case, extra spaces, "no section-8", "no children") without flagging innocent words ("kidney-shaped pool" is fine; "no smoking" fine). → tests in Task 1.
- Filters with empty/blank inputs must not hide listings (blank max price = no limit). → Task 2.
- Deposit check at exactly 1× rent passes; 1× + $1 fails. → Task 1.
- Criminal records that are arrests-only, sealed, expunged, juvenile or diversion are dropped before a landlord sees anything. → Task 1.
- Corrupt or missing localStorage must not break the app (fall back to fresh state). → Task 3.

---

### Task 1: Legal rule modules

**Files:**
- Create: `lintel/js/rules/fairHousing.js`, `lintel/js/rules/money.js`, `lintel/js/rules/screening.js`
- Test: `lintel/tests/rules.test.js`

**Interfaces:**
- Produces:
  - `checkListingText(text: string) -> Array<{phrase: string, trait: string, why: string}>`
  - `PROTECTED_TRAITS: string[]` (labels for the "never asked" panel)
  - `APPLICATION_FEE_CAP: number`, `maxDeposit(rent: number, smallLandlord: boolean) -> number`, `validateMoney({rent, deposit, appFee, smallLandlord}) -> string[]` (error messages), `commission(rent: number, rate = 0.08) -> number` (rounded to cents)
  - `meetsStandards(passport, standards) -> {meets: boolean, reasons: string[]}` where standards = `{incomeMultiple, minCredit, petsAllowed:{cats,dogs}, smokingAllowed, maxOccupants}`; a passport with `subsidy: true` and `altProofOfPayment: true` skips the credit test (SB 267)
  - `considerableRecords(records: Array<{type, offense, year, sealed?, juvenile?, outcome}>) -> same[]` dropping `outcome` of `arrest`/`diversion`/`dismissed`, and `sealed`/`juvenile`/`expunged`
  - `adverseActionNotice({renterName, address, bureau, reasons}) -> string`

- [ ] **Step 1: Write failing tests** asserting: `checkListingText("No kids, no Section 8!")` returns traits `familial status` and `source of income`; `"Kidney-shaped pool, no smoking"` returns `[]`; `maxDeposit(3000,false)===3000`, `maxDeposit(3000,true)===6000`; `validateMoney({rent:3000,deposit:3001,appFee:10})` has 1 error, `appFee:70` has 1 error; `commission(3200)===256`; `meetsStandards` fails income at 2.9× vs 3× and passes credit for subsidy+alt proof; `considerableRecords` keeps only a non-sealed adult conviction; notice text contains bureau name, "did not make this decision", "60 days".
- [ ] **Step 2:** Run `node --test lintel/tests` → FAIL (modules missing).
- [ ] **Step 3:** Implement. Checker = list of `{pattern: RegExp, trait, why}` with word boundaries.
- [ ] **Step 4:** Run `node --test lintel/tests` → PASS.
- [ ] **Step 5:** Commit.

### Task 2: Listing data and search

**Files:**
- Create: `lintel/js/data/places.js`, `lintel/js/data/listings.js`, `lintel/js/search.js`
- Test: `lintel/tests/search.test.js`

**Interfaces:**
- Produces: `PLACES: Array<{id, name, lat, lng}>` (Caltrain Palo Alto, California Ave, San Antonio, Menlo Park; Stanford; Tesla Deer Creek; Downtown PA); `LISTINGS: Listing[]` (~20 fictional, `verified` true/false, `source` 'lintel'|'facebook'|'craigslist'); `distanceMiles(a, b) -> number` (haversine); `commuteMinutes(miles) -> {bike, transit, drive}`; `filterListings(listings, filters) -> Listing[]`; `sortListings(listings, by: 'newest'|'price-asc'|'price-desc'|'distance', place?) -> Listing[]`; `DEFAULT_FILTERS` object.
- Listing fields: `id, title, address, city, lat, lng, rent, deposit, appFee, beds, baths, sqft, type('entire'|'room'), availableFrom(ISO), leaseMonths[], cats, dogs('none'|'small'|'any'), laundry('unit'|'shared'|'none'), parking, ev, ac, dishwasher, utilitiesIncluded, furnished, stepFree, rating, verified, source, sourceUrl?, standards, description, postedAt, palette`.

- [ ] **Step 1: Failing tests:** blank filters return all; `maxRent:3000` excludes 3200; `minBeds:2`; `dogs:'any'` excludes `'small'`; `verifiedOnly`; `near:{place:'caltrain-pa', miles:1}`; `availableBy` date; sort price-asc ascending.
- [ ] **Step 2:** `node --test lintel/tests` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS. **Step 5:** Commit.

### Task 3: App shell, store, router, search view

**Files:** Create `lintel/index.html`, `lintel/css/lintel.css`, `lintel/js/store.js`, `lintel/js/app.js`, `lintel/js/ui.js`, `lintel/js/views/home.js`, `lintel/js/views/search.js`, `lintel/js/views/listing.js`; Test `lintel/tests/store.test.js`

**Interfaces:**
- `store.js`: `loadState(storage) -> State`, `saveState(storage, state)`, `freshState()`; State = `{role, passport, applications[], myListings[], foundListings[], landlord:{verified}, settings:{commissionRate}}`. Corrupt JSON → `freshState()`.
- `ui.js`: `h(tag, attrs, ...children)` element helper, `money(n)`, `badge(listing)`.
- Views export `render(root, ctx)`; ctx = `{state, save(), go(hash)}`.

- [ ] Step 1: failing store test (corrupt JSON → fresh state; round trip). Step 2: fail. Step 3: implement shell + views (filters panel, list/map toggle, listing page with standards, voucher statement, Apply / View original). Step 4: tests pass and page loads in Playwright with no console errors. Step 5: commit.

### Task 4: Renter Passport, apply, applications, add-a-found-listing

**Files:** Create `lintel/js/views/passport.js`, `lintel/js/views/applications.js`, `lintel/js/views/found.js`

- [ ] Passport steps with visibility labels ("Always shared when you apply" / "Share if you choose" toggle / "Only you"), "What we never ask, and why" panel from `PROTECTED_TRAITS`, demo verify buttons, delete-my-data. Apply requires identity+credit+income done; creates application `{id, listingId, receivedAt, status:'submitted', shared:{...snapshot of shared fields}}`. Applications view shows timeline and notice on denial. Found view: paste URL (must match facebook.com or craigslist.org or any https URL), type basics → Unverified listing with scam warning. Verify in Playwright: complete passport, apply, see application. Commit.

### Task 5: Landlord side and legal page

**Files:** Create `lintel/js/views/landlord.js`, `lintel/js/views/legal.js`, `lintel/LEGAL-CHECKLIST.md`, `lintel/README.md`

- [ ] Verify (demo) → listing form running `checkListingText` live and `validateMoney`, attestations (1-year lease offer, rental registry, small-landlord), standards set before publish; queue sorted by `receivedAt`; conditional approve → consent-gated demo background check → `considerableRecords` → individualized assessment form with 7-day response notice → approve (demo e-sign, commission preview via `commission`) or deny (`adverseActionNotice`). Legal page and checklist. Verify in Playwright end to end. Commit and push.
