# Lintel

A rental marketplace for Palo Alto where renters and landlords are both verified.

- **Renters** build one profile and apply with one tap. They choose which lifestyle details landlords
  see.
- **Landlords** do four things:
  - verify their identity and ownership;
  - publish their screening standards before anyone applies;
  - create listings with a guided wizard;
  - review applicants in the order received.
- **Listings found on other sites** (Facebook Marketplace, Craigslist) can be added by link. They stay
  Unverified.
- **Lintel's fee** is a percentage of the first month's rent, paid by the landlord when a lease is
  signed.

The app has two modes:

- **Demo** (the default). Everything runs in the browser and is stored in `localStorage`. Checks are
  simulated and labeled "demo". Listings and applicants are fictional.
- **Live**. A Supabase project provides accounts (email magic links), the database, photo storage and
  server functions. Stripe handles ID checks and invoices.

## Run

Static files, no build step. From the repository root:

```sh
python3 -m http.server 8000
```

Open http://localhost:8000/lintel/. Your demo account owns the sample listing "Professorville 1BR
with garden". It has four demo applicants to review under **Your listings**.

## Test

```sh
cd lintel
npm test          # rules, application flow, API layer and server-function helpers (Node 22)
npm run test:sql  # schema, row level security and RPCs against a local Postgres 16 (see supabase/test/run.sh)
```

The legal rules live in small modules with tests:

- `js/rules/`: fair-housing wording, landlord messages, deposit and fee limits, screening standards,
  criminal-record filtering and adverse action notices.
- `js/applicationFlow.js`: conditional yes, consent, background check and decision.
- `js/rules/fairHousingRules.js`: the phrase list. `npm run gen:sql` writes the same list for Postgres
  (`supabase/generated/fair_housing_rules.sql`). A test checks that both versions agree.

The database enforces the same rules again, so a modified browser can't skip them:

- row level security on every table;
- `security definer` functions for each step of an application.

## Go live with Supabase

1. **Create a Supabase project.** Choose a US West region.
2. **Load the database.** In the SQL editor, run `supabase/generated/fair_housing_rules.sql` and then
   `supabase/schema.sql`. Both are safe to run again after changes.
3. **Set up sign-in.** Under Authentication → URL configuration, set the site URL and add a redirect
   URL for where Lintel is served, for example `https://<you>.github.io/lintel/`.
4. **Connect the site.** Paste the project URL and the **publishable (anon)** key in one of two places:
   - into `js/config.js`, which connects everyone;
   - or on the site's **Backend and setup** page, which connects only that browser.

   Never use the `service_role` key in the browser. The setup page refuses it.
5. **Deploy the server functions** with the Supabase CLI:

   ```sh
   supabase functions deploy identity-session
   supabase functions deploy screening
   supabase functions deploy stripe-webhook --no-verify-jwt
   supabase functions deploy commission-invoice --no-verify-jwt
   supabase secrets set STRIPE_SECRET_KEY=... STRIPE_WEBHOOK_SECRET=... LINTEL_HOOK_SECRET=... SITE_URL=https://<you>.github.io/lintel/
   ```

   Secrets are set in Supabase, never in this folder. Supabase provides `SUPABASE_URL`,
   `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to functions automatically.
6. **Connect Stripe.**
   - Add a webhook endpoint pointing at the `stripe-webhook` function URL. Subscribe it to
     `identity.verification_session.*` and `invoice.paid` / `invoice.voided`.
   - **After a broker is in place** (see below), add a Supabase Database Webhook on INSERT into
     `public.invoices`. It calls `commission-invoice` with the header `x-lintel-secret:
     <LINTEL_HOOK_SECRET>`.

While `app_settings.demo_checks` is `true` (the default), live mode still simulates checks:

- the ID, credit and income checks;
- background checks.

Turn it off once a screening company is connected:

```sql
update app_settings set demo_checks = false;
```

Then set `bureau_name`, `bureau_phone` and `bureau_site` to that company's details. They're printed
on adverse action notices.

## Before launch

See [LEGAL-CHECKLIST.md](LEGAL-CHECKLIST.md). The blockers are:

- a broker license, or a broker of record, before charging the commission;
- a contract with a licensed screening company (a consumer reporting agency);
- a lawyer's review of the rules and notices.

Bundled libraries:

- Leaflet 1.9.4 in `vendor/leaflet` (BSD-2-Clause);
- supabase-js 2.119.2 in `vendor/supabase` (MIT).

Each has its license file next to it.
