# Lintel v2: Airbnb-grade UI and a real backend

Status: approved by Cyrus on 2026-12-13 ("Make sure UI is beautiful and intuitive… Apple style fonts,
mixed with AirBnB functionality… back end ready to use… people can create listings, and also create a
profile for themself… use good engineering judgement"). Builds on
`2026-12-13-lintel-rental-app-design.md`, whose legal rules all still apply.

## Intent

v1 proved the flows. v2 makes Lintel feel like a product people would trust with a home search, and
makes it runnable for real: accounts, profiles, listings with photos, applications, messages and saved
homes stored in a database that itself enforces the privacy and fair-housing rules.

## Goals

1. **Look**: Apple system typography, a calm white canvas, one confident accent, photo-first cards,
   no template tells. Works beautifully on a phone first.
2. **Airbnb-style function**: pill search bar (where · move-in · budget), category bar, list + map split
   with price pins, filters sheet with progressive disclosure and a live "Show N homes" count, save to
   favorites, listing pages with a photo gallery and a sticky apply card, a host-style listing wizard,
   inbox, public profiles, reviews of landlords, a bottom tab bar on phones.
3. **Everyone can create a profile** (public: name, photo, about, verified badges, member since;
   private: the renter profile used for applications) and **anyone verified can create listings**.
4. **Backend ready to use**: Supabase (Postgres + Auth + Storage + Edge Functions). Paste a project URL
   and publishable key into `lintel/js/config.js`, run one SQL file, and it works. Without keys the app
   runs in demo mode (browser only), as v1 does.
5. **Rules enforced server-side**: the database, not the page, decides what a landlord can read,
   which application steps are allowed in which order, and whether a listing may be published.

## Non-goals

- Rent collection, lease storage/e-signing with a real provider, tenant reviews written by landlords,
  native apps, email alerts (saved searches show "new since you looked" instead; email is a later edge
  function).
- Real credit and background checks: they need a contract with a consumer reporting agency. The
  screening adapter exists with a demo implementation and a documented seam.

## Anti-goals

- Landlords able to read any renter field the renter did not share, by any API path.
- Any way to move an application out of the legal order (check before conditional yes or consent,
  denial on a record before assessment and response window).
- Secrets in the browser: only the publishable (anon) key ships; Stripe and service keys live in edge
  function secrets.
- AI-template look: tracked-caps eyebrows, gradient washes, identical grey-shadow cards, emoji icons.

## Design language (frontend)

- **Type**: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", system-ui,
  sans-serif` (Inter from Google Fonts as the non-Apple fallback). Display 600–700 weight with slight
  negative tracking like apple.com; body 17px/1.47 (Apple's body size); captions 13px. Sentence case
  everywhere.
- **Colour**: white `#ffffff` canvas; ink `#1d1d1f`; secondary `#6e6e73`; hairline `#e5e5ea`; fill
  `#f5f5f7`; accent **Redwood** `#b3261e` (Palo Alto is named for its redwood) for primary actions,
  price pins on hover/selection and the brand mark; verified green `#1f7a4d`; unverified amber
  `#a15c00`. Dark mode is the same palette at night (`#000`/`#1c1c1e` surfaces, accent `#ff6b5e`).
- **Shape**: 12px card radius, 999px pills, shadows only on floating things (search pill, sticky apply
  card, map pins, sheets). Line icons drawn as inline SVG (one consistent 1.75px stroke set).
- **Motion**: sheets slide up, heart pops on save; nothing animates on its own. Respects
  reduced-motion.
- **Imagery**: real uploaded photos when present (multi-photo swipe carousel on cards). Sample listings
  use refined architectural illustrations generated from listing data (no stock photos).

## Information architecture

Desktop header: logo · search pill · "List your place" · avatar menu (Profile, Renter profile,
Applications, Saved, Messages, Your listings, Sign out). Phone: compact search pill at top; bottom tab
bar (Explore, Saved, Applications, Inbox, Profile); landlords see Listings instead of Applications.

Routes (hash): `#/` explore · `#/listing/:id` · `#/saved` · `#/inbox` and `#/inbox/:threadId` ·
`#/applications` · `#/renter` (renter profile) · `#/profile` (edit own) and `#/u/:id` (public) ·
`#/host` (your listings) · `#/host/new` and `#/host/edit/:id` (wizard) · `#/host/listing/:id`
(applicants) · `#/found` · `#/legal` · `#/setup` (backend status and setup checklist).

## Key screens

- **Explore**: search pill (Where: place or city; Move in by: date; Budget: max rent; then search),
  category bar (All, Near Caltrain, Bike to Research Park, Entire homes, Private rooms, Furnished,
  Pets welcome, EV charging, Short leases, Verified only — each a preset filter), result grid
  (photo carousel, heart, title line, distance/commute line, availability, price **bold** /month,
  landlord rating, Verified/Unverified chip) beside a sticky map with price pins (hover a card →
  pin highlights; click pin → mini card). Phone: list with floating "Map" button toggling a full map.
  "Filters" button opens a sheet: price range with histogram, rooms, type, move-in & lease, pets,
  "Show more" for amenities, accessibility, upfront costs, landlord; footer "Clear all" + "Show N homes".
  Save search button stores the current filters.
- **Listing**: gallery (1 large + 4 small on desktop, swipe on phone, "Show all photos" sheet),
  title, location line, chips; host card (photo, name, verified badges, member since, rating → public
  profile); highlights; description; amenities grid with icons ("Show all"); "What this landlord
  checks"; location map; reviews; fair-housing + voucher note. Sticky card: rent, deposit, fee,
  "Apply with your profile" (or finish-profile/sign-in states), "Message landlord", "Request a tour"
  (prefilled message with 3 proposed times).
- **Listing wizard** (Airbnb "become a host" pattern, one question per step with progress bar and
  Back/Next): Type → Location → Basics (beds/baths/size) → Amenities → Photos (drag/drop, reorder,
  cover photo; client-side resize to 1600px JPEG) → Title & description (live fair-housing checker) →
  Price & upfront costs (deposit/fee limits live) → Your standards → Commitments → Review & publish.
  Drafts save automatically.
- **Profile**: public page (photo, name, about, verified badges, member since, listings if landlord,
  reviews received as landlord). Edit page: photo upload, display name, about, phone optional (only
  you), plus a link to the private renter profile.
- **Renter profile**: v1's sections restyled as a clean settings-style list, with the same
  "shared / you choose / only you" labels and verification rows.
- **Applications / applicant review / inbox**: v1 flows restyled; inbox is two-pane on desktop.
  Landlord messages are checked for questions about protected traits ("do you have kids", "where are
  you from", "are you married", "Section 8") and blocked with an explanation.

## Backend (Supabase)

`lintel/supabase/schema.sql` (one idempotent file) creates:

- `profiles` (public card; row per auth user, created by trigger), `renter_profiles` (private),
  `verifications` (kind identity|credit|income|ownership; written only by edge functions/service role,
  or by `demo_verify()` when `app_settings.demo_checks` is true), `listings` (+ `listing_photos`),
  `found_listings`, `saved_listings`, `saved_searches`, `applications` (+ `application_events`),
  `threads` + `messages`, `reviews`, `reports`, `invoices`, `app_settings`.
- RLS on every table, explicit grants. Applications have **no direct insert/update grants**; every
  change goes through `security definer` functions that enforce the legal order:
  `apply_to_listing`, `app_conditional`, `app_consent`, `app_run_check` (demo or provider results),
  `app_assess`, `app_respond`, `app_approve`, `app_deny` (reasons must be from the allowed set; notice
  text built server-side), `app_sign_lease` (writes a pending commission invoice), `app_withdraw`.
- The application snapshot is built **in the database** from the renter's profile and share settings,
  so the landlord's copy can never contain unshared fields.
- Listing publish trigger: owner verified (identity + ownership), deposit ≤ 1× rent (2× with
  small-landlord attestation), fee ≤ cap, all attestations true, standards in range, and the
  fair-housing language rules — generated from the same rule list the browser uses
  (`js/rules/fairHousingRules.js` → `supabase/generated/fair_housing_rules.sql`), with a parity test.
- Storage buckets `listing-photos` and `avatars`: public read, write only under `<uid>/…`.
- Edge functions (`supabase/functions/`): `identity-session` (Stripe Identity), `stripe-webhook`
  (marks verifications, invoices paid), `screening` (adapter: demo now, provider later),
  `commission-invoice` (Stripe invoice to landlord). Core logic in plain modules tested with Node;
  Deno handlers are thin.

## Approaches considered

- **Supabase + static frontend (picked)**: the repo already uses Supabase; RLS lets the database
  enforce privacy; free tier; GitHub Pages hosting stays.
- Node/Express API + Postgres on a host: more code to secure and run; no auth/storage built in.
- Firebase: rules language is weaker for relational checks like "landlord of this listing"; NoSQL fits
  applications poorly.
- Frontend framework rewrite (React/Next): better at scale, but needs a build pipeline the repo doesn't
  have; vanilla modules with a small component helper are enough for this size. Revisit at launch.

## Builder's calls (Claude)

- supabase-js 2.119.2 via jsDelivr ESM, loaded only when configured.
- Separate Supabase project for Lintel (not the portfolio leaderboard project).
- One `api` interface with `LocalBackend` (demo, localStorage + IndexedDB for photos) and
  `SupabaseBackend`; views only talk to `api`.
- Tests: Node for JS logic and backends' shared contract (LocalBackend); SQL tests on local Postgres
  16 with a Supabase auth stub (roles anon/authenticated, `auth.uid()` from JWT claims) covering RLS
  and every application transition.
- Demo mode signs you in as a local demo user automatically; you can rename yourself and sign out
  (which clears local data). Supabase mode uses email magic links.
- Supabase mode shows only real listings and pasted-in found listings; the fictional samples and demo
  applicants exist only in demo mode. `supabase/seed.sql` is for local testing only.
- No geocoding service: the wizard's location step takes the address and city, then lets the landlord
  drop/drag a pin on the map (defaults to the city centre). Distances use that pin.
- New verifications in Supabase mode stay in demo mode (`app_settings.demo_checks = true`) until the
  owner switches it off after connecting Stripe Identity and a screening company.
- Reviews: one per renter per landlord, only from renters with a signed lease on that landlord's
  listing; 1–5 stars plus text.
- Inbox refreshes on open and every 15 s while open (Supabase Realtime is a later upgrade).
- Photo uploads: JPEG/PNG/WebP, resized in the browser to ≤1600px, ≤10 photos per listing, 5 MB
  bucket limit; demo mode keeps them in IndexedDB.
