-- Lintel database. Paste into Supabase: SQL Editor -> New query -> Run, after
-- supabase/generated/fair_housing_rules.sql. Safe to run again: it creates what is missing and
-- replaces functions and policies, keeping data.
--
-- Security model
--   * Row level security is on for every table, and grants are explicit (Supabase grants anon and
--     authenticated everything by default; we revoke and grant back only what each table needs).
--   * The browser only ever has the publishable (anon) key. Verifications are written by edge
--     functions with the service role, or by demo_verify() while app_settings.demo_checks is on.
--   * Applications have no direct write grants. Every step goes through a function below that
--     enforces California's fair-housing order of events and builds what the landlord may see.

-- ---------------------------------------------------------------------------------------------
-- Settings
create table if not exists public.app_settings (
  id boolean primary key default true check (id),
  demo_checks boolean not null default true,
  bureau_name text not null default 'Demo Screening Bureau',
  bureau_phone text not null default '(000) 000-0000',
  bureau_site text not null default 'example.com/demo-bureau',
  commission_rate numeric(5,4) not null default 0.08 check (commission_rate between 0 and 0.25),
  app_fee_cap numeric(8,2) not null default 62.02,
  response_days int not null default 7 check (response_days >= 5)
);
insert into public.app_settings (id) values (true) on conflict do nothing;
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to anon, authenticated;
drop policy if exists "settings are public" on public.app_settings;
create policy "settings are public" on public.app_settings for select to anon, authenticated using (true);

create or replace function public.settings() returns public.app_settings
language sql stable security definer set search_path = public as $$ select * from app_settings limit 1 $$;

-- ---------------------------------------------------------------------------------------------
-- Profiles: the public card every user has.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  about text not null default '' check (char_length(about) <= 1000),
  city text not null default '' check (char_length(city) <= 60),
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  identity_verified boolean not null default false,
  owner_verified boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant update (display_name, about, city, avatar_url) on public.profiles to authenticated;
drop policy if exists "profiles are public" on public.profiles;
create policy "profiles are public" on public.profiles for select to anon, authenticated using (true);
drop policy if exists "edit own profile" on public.profiles;
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name)
  values (new.id, coalesce(left(new.raw_user_meta_data->>'display_name', 60), ''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------------------------
-- Renter profiles: private to their owner. What a landlord sees is copied into an application by
-- apply_to_listing(), following the share settings.
create table if not exists public.renter_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  full_name text not null default '' check (char_length(full_name) <= 100),
  email text not null default '' check (char_length(email) <= 200),
  monthly_income numeric(10,2) not null default 0 check (monthly_income >= 0),
  employer text not null default '' check (char_length(employer) <= 100),
  subsidy boolean not null default false,
  subsidy_amount numeric(10,2) not null default 0 check (subsidy_amount >= 0),
  alt_proof_of_payment boolean not null default false,
  occupants int not null default 1 check (occupants between 1 and 12),
  move_in date,
  budget numeric(10,2) check (budget is null or budget >= 0),
  cats int not null default 0 check (cats between 0 and 5),
  dogs int not null default 0 check (dogs between 0 and 5),
  smoker boolean not null default false,
  lifestyle jsonb not null default '{}'::jsonb,
  share jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.renter_profiles enable row level security;
revoke all on public.renter_profiles from anon, authenticated;
grant select, insert, update, delete on public.renter_profiles to authenticated;
drop policy if exists "own renter profile" on public.renter_profiles;
create policy "own renter profile" on public.renter_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Verifications: identity, credit and income for renters; identity and ownership for landlords.
create table if not exists public.verifications (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('identity','credit','income','ownership')),
  status text not null check (status in ('pending','verified','failed')),
  detail jsonb not null default '{}'::jsonb,
  provider text not null default 'demo',
  provider_ref text,
  verified_at timestamptz,
  expires_at timestamptz,
  primary key (user_id, kind)
);
alter table public.verifications enable row level security;
revoke all on public.verifications from anon, authenticated;
grant select on public.verifications to authenticated;
drop policy if exists "read own verifications" on public.verifications;
create policy "read own verifications" on public.verifications for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.is_verified(uid uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from verifications v where v.user_id = uid and v.kind = k and v.status = 'verified'
                 and (v.expires_at is null or v.expires_at > now()))
$$;

create or replace function public.sync_badges() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid := coalesce(new.user_id, old.user_id);
begin
  update profiles set identity_verified = is_verified(uid, 'identity'),
                      owner_verified = is_verified(uid, 'ownership')
  where id = uid;
  return null;
end $$;
drop trigger if exists verifications_badges on public.verifications;
create trigger verifications_badges after insert or update or delete on public.verifications
  for each row execute function public.sync_badges();

-- Simulated checks for demo mode. Turn demo_checks off once real providers are connected.
create or replace function public.demo_verify(p_kind text) returns public.verifications
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  d jsonb := '{}'::jsonb;
  exp timestamptz;
  income numeric;
  row verifications;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not (select demo_checks from app_settings) then raise exception 'Demo checks are turned off.'; end if;
  if p_kind = 'credit' then
    d := jsonb_build_object('score', 660 + abs(hashtext(uid::text)) % 120, 'bureau', 'Demo Screening Bureau');
    exp := now() + interval '30 days';
  elsif p_kind = 'income' then
    select monthly_income into income from renter_profiles where user_id = uid;
    if coalesce(income, 0) <= 0 then raise exception 'Enter your monthly income first.'; end if;
    d := jsonb_build_object('monthly_income', income);
  elsif p_kind not in ('identity', 'ownership') then
    raise exception 'Unknown check %', p_kind;
  end if;
  insert into verifications (user_id, kind, status, detail, provider, verified_at, expires_at)
  values (uid, p_kind, 'verified', d, 'demo', now(), exp)
  on conflict (user_id, kind) do update set status = 'verified', detail = excluded.detail, provider = 'demo',
    verified_at = now(), expires_at = excluded.expires_at
  returning * into row;
  return row;
end $$;
revoke all on function public.demo_verify(text) from anon, public;
grant execute on function public.demo_verify(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Fair-housing language (rules come from generated/fair_housing_rules.sql)
create or replace function public.fair_housing_findings(t text, k text default 'listing')
returns table (trait text, why text, phrase text)
language sql stable security definer set search_path = public as $$
  select distinct on (r.trait) r.trait, r.why, regexp_substr(t, r.pattern, 1, 1, 'i')
  from fair_housing_rules r
  where r.kind = k and t ~* r.pattern
  order by r.trait, r.id
$$;
grant execute on function public.fair_housing_findings(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Listings
create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','published','rented','archived')),
  title text not null default '' check (char_length(title) <= 80),
  description text not null default '' check (char_length(description) <= 3000),
  address text not null default '' check (char_length(address) <= 120),
  city text not null default 'Palo Alto' check (char_length(city) <= 60),
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  type text not null default 'entire' check (type in ('entire','room')),
  beds int not null default 1 check (beds between 0 and 10),
  baths numeric(3,1) not null default 1 check (baths between 0.5 and 10),
  sqft int not null default 0 check (sqft between 0 and 20000),
  rent numeric(10,2) not null default 0 check (rent >= 0),
  deposit numeric(10,2) not null default 0 check (deposit >= 0),
  app_fee numeric(8,2) not null default 0 check (app_fee >= 0),
  available_from date,
  lease_months int[] not null default '{12}',
  cats boolean not null default false,
  dogs text not null default 'none' check (dogs in ('none','small','any')),
  laundry text not null default 'shared' check (laundry in ('unit','shared','none')),
  parking boolean not null default false,
  ev boolean not null default false,
  ac boolean not null default false,
  dishwasher boolean not null default false,
  utilities_included boolean not null default false,
  furnished boolean not null default false,
  step_free boolean not null default false,
  income_multiple numeric(3,1) not null default 3,
  min_credit int not null default 650,
  max_occupants int not null default 2,
  smoking_allowed boolean not null default false,
  small_landlord boolean not null default false,
  attest jsonb not null default '{}'::jsonb,
  photos text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists listings_status_idx on public.listings (status);
create index if not exists listings_owner_idx on public.listings (owner_id);
alter table public.listings enable row level security;
revoke all on public.listings from anon, authenticated;
grant select on public.listings to anon, authenticated;
grant insert, update, delete on public.listings to authenticated;
drop policy if exists "published listings are public" on public.listings;
create policy "published listings are public" on public.listings for select to anon, authenticated
  using (status = 'published' or owner_id = (select auth.uid()));
drop policy if exists "create own listing" on public.listings;
create policy "create own listing" on public.listings for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "edit own listing" on public.listings;
create policy "edit own listing" on public.listings for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "delete own draft" on public.listings;
create policy "delete own draft" on public.listings for delete to authenticated
  using (owner_id = (select auth.uid()) and status = 'draft');

create or replace function public.listing_publish_errors(l public.listings) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare
  errs text[] := '{}';
  s app_settings := settings();
  f record;
begin
  if not (is_verified(l.owner_id, 'identity') and is_verified(l.owner_id, 'ownership')) then
    errs := errs || 'Verify your ID and ownership before publishing.';
  end if;
  if btrim(l.title) = '' then errs := errs || 'Add a title.'; end if;
  if btrim(l.address) = '' then errs := errs || 'Add the street address.'; end if;
  if l.rent <= 0 then errs := errs || 'Enter the monthly rent.'; end if;
  if l.deposit > l.rent * (case when l.small_landlord then 2 else 1 end) then
    errs := errs || 'California limits the deposit to one month’s rent (two only for small landlords).';
  end if;
  if l.app_fee > s.app_fee_cap then errs := errs || format('California caps screening fees at $%s.', s.app_fee_cap); end if;
  if l.min_credit not between 300 and 850 then errs := errs || 'Minimum credit score must be between 300 and 850.'; end if;
  if not (l.income_multiple > 0 and l.income_multiple <= 3) then errs := errs || 'Income requirement can be at most 3× rent.'; end if;
  if l.max_occupants < 1 then errs := errs || 'Set how many people can live here.'; end if;
  if coalesce(array_length(l.photos, 1), 0) > 10 then errs := errs || 'Use at most 10 photos.'; end if;
  if not (coalesce((l.attest->>'fairHousing')::boolean, false) and coalesce((l.attest->>'vouchers')::boolean, false)
          and coalesce((l.attest->>'oneYearLease')::boolean, false) and coalesce((l.attest->>'registry')::boolean, false)) then
    errs := errs || 'Confirm every statement under “Your commitments”.';
  end if;
  for f in select * from fair_housing_findings(l.title || E'\n' || l.description, 'listing') loop
    errs := errs || format('Rewrite “%s”: %s', f.phrase, f.why);
  end loop;
  return errs;
end $$;
grant execute on function public.listing_publish_errors(public.listings) to authenticated;

-- Runs with the caller's role (not security definer) so it can tell users from the service role.
create or replace function public.listings_guard() returns trigger
language plpgsql set search_path = public as $$
declare errs text[];
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.owner_id := old.owner_id;
    if old.status = 'rented' and new.status = 'published' and current_user not in ('postgres', 'service_role') then
      raise exception 'This home is rented. Create a new listing to rent it again.';
    end if;
  end if;
  if new.status = 'rented' and (tg_op = 'INSERT' or old.status <> 'rented') and current_user not in ('postgres', 'service_role') then
    raise exception 'A listing becomes rented when a lease is signed.';
  end if;
  if new.status = 'published' then
    errs := listing_publish_errors(new);
    if coalesce(array_length(errs, 1), 0) > 0 then
      raise exception '%', array_to_string(errs, ' | ') using errcode = 'check_violation';
    end if;
    if tg_op = 'INSERT' or old.status <> 'published' then new.published_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists listings_guard on public.listings;
create trigger listings_guard before insert or update on public.listings for each row execute function public.listings_guard();

-- ---------------------------------------------------------------------------------------------
-- Found listings: links people paste in from other sites. Never fetched or copied.
create table if not exists public.found_listings (
  id uuid primary key default gen_random_uuid(),
  added_by uuid default auth.uid() references auth.users(id) on delete set null,
  url text not null check (url ~ '^https://[^\s]+$' and char_length(url) <= 500),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  rent numeric(10,2) not null check (rent > 0),
  beds int not null default 1 check (beds between 0 and 10),
  type text not null default 'entire' check (type in ('entire','room')),
  city text not null default 'Palo Alto' check (char_length(city) <= 60),
  available_from date,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.found_listings enable row level security;
revoke all on public.found_listings from anon, authenticated;
grant select on public.found_listings to anon, authenticated;
grant insert, delete on public.found_listings to authenticated;
drop policy if exists "found listings are public" on public.found_listings;
create policy "found listings are public" on public.found_listings for select to anon, authenticated using (not hidden);
drop policy if exists "add found listing" on public.found_listings;
create policy "add found listing" on public.found_listings for insert to authenticated with check (added_by = (select auth.uid()) and not hidden);
drop policy if exists "remove own found listing" on public.found_listings;
create policy "remove own found listing" on public.found_listings for delete to authenticated using (added_by = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Saved homes and saved searches
create table if not exists public.saved_listings (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.saved_listings enable row level security;
revoke all on public.saved_listings from anon, authenticated;
grant select, insert, delete on public.saved_listings to authenticated;
drop policy if exists "own saved" on public.saved_listings;
create policy "own saved" on public.saved_listings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  filters jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.saved_searches enable row level security;
revoke all on public.saved_searches from anon, authenticated;
grant select, insert, update, delete on public.saved_searches to authenticated;
drop policy if exists "own searches" on public.saved_searches;
create policy "own searches" on public.saved_searches for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Storage: photos are public to view; you can only write inside a folder named after your user id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('listing-photos', 'listing-photos', true, 5242880, '{image/jpeg,image/png,image/webp}'),
  ('avatars', 'avatars', true, 2097152, '{image/jpeg,image/png,image/webp}')
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "lintel upload own folder" on storage.objects;
create policy "lintel upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id in ('listing-photos', 'avatars') and (storage.foldername(name))[1] = (select auth.uid()::text));
drop policy if exists "lintel update own folder" on storage.objects;
create policy "lintel update own folder" on storage.objects for update to authenticated
  using (bucket_id in ('listing-photos', 'avatars') and (storage.foldername(name))[1] = (select auth.uid()::text));
drop policy if exists "lintel delete own folder" on storage.objects;
create policy "lintel delete own folder" on storage.objects for delete to authenticated
  using (bucket_id in ('listing-photos', 'avatars') and (storage.foldername(name))[1] = (select auth.uid()::text));
-- Listing your own uploads (needed for upsert/delete through the API); public buckets serve reads.
drop policy if exists "lintel read own folder" on storage.objects;
create policy "lintel read own folder" on storage.objects for select to authenticated
  using (bucket_id in ('listing-photos', 'avatars') and (storage.foldername(name))[1] = (select auth.uid()::text));

-- APPLICATIONS-AND-MESSAGES (Task 3 continues below)
-- ---------------------------------------------------------------------------------------------
-- Applications. Status order: submitted -> conditional -> (consent) -> cleared | review -> approved
-- -> leased; denied or withdrawn end it. Only the functions below change an application.
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  renter_id uuid not null references auth.users(id) on delete cascade,
  landlord_id uuid not null references auth.users(id) on delete cascade,
  received_at timestamptz not null default clock_timestamp(),
  status text not null default 'submitted'
    check (status in ('submitted','conditional','cleared','review','approved','leased','denied','withdrawn')),
  consent boolean not null default false,
  snapshot jsonb not null,
  meets jsonb not null,
  records jsonb not null default '[]'::jsonb,
  excluded_count int not null default 0,
  review_due timestamptz,
  response jsonb,
  assessment jsonb,
  notice text,
  stopped_at int,
  commission jsonb
);
create unique index if not exists applications_one_open on public.applications (listing_id, renter_id)
  where status not in ('denied', 'withdrawn');
create index if not exists applications_landlord_idx on public.applications (landlord_id);
alter table public.applications enable row level security;
revoke all on public.applications from anon, authenticated;
grant select on public.applications to authenticated;
drop policy if exists "participants read applications" on public.applications;
create policy "participants read applications" on public.applications for select to authenticated
  using (renter_id = (select auth.uid()) or landlord_id = (select auth.uid()));

drop policy if exists "applicants see their listings" on public.listings;
create policy "applicants see their listings" on public.listings for select to authenticated
  using (exists (select 1 from public.applications a where a.listing_id = listings.id and a.renter_id = (select auth.uid())));

create table if not exists public.application_events (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.applications(id) on delete cascade,
  actor uuid,
  status text not null,
  note text,
  at timestamptz not null default clock_timestamp()
);
alter table public.application_events enable row level security;
revoke all on public.application_events from anon, authenticated;
grant select on public.application_events to authenticated;
drop policy if exists "participants read events" on public.application_events;
create policy "participants read events" on public.application_events for select to authenticated
  using (exists (select 1 from public.applications a where a.id = application_id
                 and (a.renter_id = (select auth.uid()) or a.landlord_id = (select auth.uid()))));

-- Background-check results, written by the screening edge function (service role).
create table if not exists public.screening_results (
  application_id uuid primary key references public.applications(id) on delete cascade,
  records jsonb not null default '[]'::jsonb,
  provider text not null default 'demo',
  created_at timestamptz not null default now()
);
-- The screening function stores only records a landlord may consider, plus how many it dropped.
alter table public.screening_results add column if not exists excluded_count int not null default 0;
alter table public.screening_results enable row level security;
revoke all on public.screening_results from anon, authenticated;

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.applications(id) on delete cascade,
  landlord_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(10,2) not null check (amount >= 0),
  rate numeric(5,4) not null,
  status text not null default 'pending' check (status in ('pending','sent','paid','void')),
  stripe_invoice_id text,
  created_at timestamptz not null default now()
);
alter table public.invoices enable row level security;
revoke all on public.invoices from anon, authenticated;
grant select on public.invoices to authenticated;
drop policy if exists "landlord reads own invoices" on public.invoices;
create policy "landlord reads own invoices" on public.invoices for select to authenticated
  using (landlord_id = (select auth.uid()));

-- Helpers ------------------------------------------------------------------------------------
create or replace function public.num_text(n numeric) returns text language sql immutable as $$
  select case when n = trunc(n) then trunc(n)::text else rtrim(rtrim(n::text, '0'), '.') end
$$;

-- Same reasons, word for word, as js/rules/screening.js meetsStandards().
create or replace function public.meets_standards(s jsonb, l public.listings) returns jsonb
language plpgsql immutable as $$
declare
  reasons text[] := '{}';
  subsidy numeric := case when coalesce((s->>'subsidy')::boolean, false) then coalesce((s->>'subsidyAmount')::numeric, 0) else 0 end;
  share numeric := greatest(l.rent - subsidy, 0);
  waived boolean := coalesce((s->>'subsidy')::boolean, false) and coalesce((s->>'altProofOfPayment')::boolean, false);
begin
  if l.income_multiple > 0 and coalesce((s->>'monthlyIncome')::numeric, 0) < share * l.income_multiple then
    reasons := reasons || format('Monthly income is below %s× the renter’s share of rent.', num_text(l.income_multiple));
  end if;
  if l.min_credit > 0 and not waived and not (coalesce((s->>'creditScore')::int, 0) >= l.min_credit) then
    reasons := reasons || format('Credit score is below %s.', l.min_credit);
  end if;
  if coalesce((s#>>'{pets,dogs}')::int, 0) > 0 and l.dogs = 'none' then
    reasons := reasons || 'Dogs are not allowed in this unit (assistance animals are not pets and are always allowed).'::text;
  end if;
  if coalesce((s#>>'{pets,cats}')::int, 0) > 0 and not l.cats then
    reasons := reasons || 'Cats are not allowed in this unit (assistance animals are not pets and are always allowed).'::text;
  end if;
  if coalesce((s->>'smoker')::boolean, false) and not l.smoking_allowed then
    reasons := reasons || 'Smoking is not allowed in this unit.'::text;
  end if;
  if l.max_occupants > 0 and coalesce((s->>'occupants')::int, 1) > l.max_occupants then
    reasons := reasons || format('More than %s occupants.', l.max_occupants);
  end if;
  return jsonb_build_object('meets', coalesce(array_length(reasons, 1), 0) = 0, 'reasons', to_jsonb(reasons));
end $$;

create or replace function public.app_log(a uuid, st text, note text default null) returns void
language sql security definer set search_path = public as $$
  insert into application_events (application_id, actor, status, note) values (a, auth.uid(), st, note)
$$;
revoke all on function public.app_log(uuid, text, text) from anon, authenticated, public;

create or replace function public.app_get(p_id uuid, p_role text) returns public.applications
language plpgsql security definer set search_path = public as $$
declare a applications;
begin
  select * into a from applications where id = p_id for update;
  if not found then raise exception 'Application not found.'; end if;
  if p_role = 'landlord' and a.landlord_id is distinct from auth.uid() then raise exception 'Only the landlord can do this.'; end if;
  if p_role = 'renter' and a.renter_id is distinct from auth.uid() then raise exception 'Only the applicant can do this.'; end if;
  return a;
end $$;
revoke all on function public.app_get(uuid, text) from anon, authenticated, public;

create or replace function public.step_index(st text, stopped int) returns int language sql immutable as $$
  select case st when 'submitted' then 1 when 'conditional' then 2 when 'review' then 3 when 'cleared' then 4
    when 'approved' then 5 when 'leased' then 6 else coalesce(stopped, 1) end
$$;

-- Applying ------------------------------------------------------------------------------------
create or replace function public.apply_to_listing(p_listing uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  l listings;
  p renter_profiles;
  cred verifications;
  inc verifications;
  existing uuid;
  opt jsonb := '{}'::jsonb;
  k text;
  snap jsonb;
  new_id uuid;
begin
  if uid is null then raise exception 'Sign in to apply.'; end if;
  select * into l from listings where id = p_listing;
  if not found or l.status <> 'published' then raise exception 'This home is not taking applications.'; end if;
  if l.owner_id = uid then raise exception 'You can''t apply to your own listing.'; end if;
  select id into existing from applications where listing_id = p_listing and renter_id = uid and status not in ('denied','withdrawn');
  if existing is not null then return existing; end if;
  if not (is_verified(uid, 'identity') and is_verified(uid, 'credit') and is_verified(uid, 'income')) then
    raise exception 'Verify your ID, credit and income in your renter profile first.';
  end if;
  select * into p from renter_profiles where user_id = uid;
  if not found or btrim(p.full_name) = '' then raise exception 'Add your full name to your renter profile first.'; end if;
  select * into cred from verifications where user_id = uid and kind = 'credit';
  select * into inc from verifications where user_id = uid and kind = 'income';

  if coalesce((p.share->>'employer')::boolean, false) and btrim(p.employer) <> '' then opt := opt || jsonb_build_object('employer', p.employer); end if;
  foreach k in array array['schedule','social','guests','about'] loop
    if coalesce((p.share->>k)::boolean, false) and coalesce(btrim(p.lifestyle->>k), '') <> '' then
      opt := opt || jsonb_build_object(k, left(p.lifestyle->>k, 400));
    end if;
  end loop;
  if coalesce((p.share->>'wfh')::boolean, false) then
    opt := opt || jsonb_build_object('wfh', case when coalesce((p.lifestyle->>'wfh')::boolean, false) then 'Works from home' else 'Works on site' end);
  end if;

  snap := jsonb_build_object(
    'name', btrim(p.full_name), 'identityVerified', true, 'incomeVerified', true,
    'monthlyIncome', coalesce((inc.detail->>'monthly_income')::numeric, 0),
    'creditScore', coalesce((cred.detail->>'score')::int, 0), 'bureau', coalesce(cred.detail->>'bureau', ''),
    'occupants', p.occupants, 'moveIn', p.move_in, 'pets', jsonb_build_object('cats', p.cats, 'dogs', p.dogs),
    'smoker', p.smoker, 'subsidy', p.subsidy, 'subsidyAmount', p.subsidy_amount, 'altProofOfPayment', p.alt_proof_of_payment,
    'optional', opt);
  insert into applications (listing_id, renter_id, landlord_id, snapshot, meets)
  values (p_listing, uid, l.owner_id, snap, meets_standards(snap, l)) returning id into new_id;
  perform app_log(new_id, 'submitted');
  return new_id;
end $$;

-- Landlord and renter steps ---------------------------------------------------------------------
create or replace function public.app_conditional(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'landlord'); earlier record;
begin
  if a.status <> 'submitted' then raise exception 'Only a new application can get a conditional yes.'; end if;
  if exists (select 1 from listings where id = a.listing_id and status = 'rented') then raise exception 'This home is already rented.'; end if;
  -- California (AB 2493): consider applications in the order received.
  select snapshot->>'name' as name into earlier from applications
  where listing_id = a.listing_id and received_at < a.received_at and status = 'submitted' and (meets->>'meets')::boolean
  order by received_at limit 1;
  if found then raise exception 'Decide on % first: they applied earlier and meet your standards.', earlier.name; end if;
  update applications set status = 'conditional' where id = p_id;
  perform app_log(p_id, 'conditional');
end $$;

create or replace function public.app_consent(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'renter');
begin
  if a.status <> 'conditional' then raise exception 'Consent is asked for only after a conditional yes.'; end if;
  update applications set consent = true where id = p_id;
  perform app_log(p_id, 'consent');
end $$;

create or replace function public.app_run_check(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  a applications := app_get(p_id, 'landlord');
  raw jsonb;
  kept jsonb;
  dropped int := 0;
  s app_settings := settings();
  next_status text;
begin
  if a.status <> 'conditional' then raise exception 'Background checks run only after a conditional yes.'; end if;
  if not a.consent then raise exception 'The renter has not given consent for a background check yet.'; end if;
  select records, excluded_count into raw, dropped from screening_results where application_id = p_id;
  if raw is null then
    if s.demo_checks then raw := '[]'::jsonb; else raise exception 'The background check is still running. Try again in a few minutes.'; end if;
  end if;
  -- Fair-chance rules: only adult convictions that are not sealed or expunged may be considered.
  select coalesce(jsonb_agg(r), '[]'::jsonb) into kept from jsonb_array_elements(raw) r
  where r->>'outcome' = 'conviction' and not coalesce((r->>'sealed')::boolean, false)
    and not coalesce((r->>'juvenile')::boolean, false) and not coalesce((r->>'expunged')::boolean, false);
  next_status := case when jsonb_array_length(kept) > 0 then 'review' else 'cleared' end;
  update applications set records = kept, excluded_count = coalesce(dropped, 0) + jsonb_array_length(raw) - jsonb_array_length(kept), status = next_status,
    review_due = case when next_status = 'review' then now() + make_interval(days => s.response_days) end
  where id = p_id;
  perform app_log(p_id, next_status);
  return next_status;
end $$;

create or replace function public.app_assess(p_id uuid, p_assessment jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'landlord');
begin
  if a.status <> 'review' then raise exception 'No record to assess.'; end if;
  update applications set assessment = jsonb_build_object(
    'nature', left(coalesce(p_assessment->>'nature', ''), 1000), 'timeSince', left(coalesce(p_assessment->>'timeSince', ''), 1000),
    'rehabilitation', left(coalesce(p_assessment->>'rehabilitation', ''), 1000), 'relevance', left(coalesce(p_assessment->>'relevance', ''), 1000),
    'at', now()) where id = p_id;
  perform app_log(p_id, 'assessment');
end $$;

create or replace function public.app_respond(p_id uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'renter');
begin
  if a.status <> 'review' then raise exception 'Nothing to respond to.'; end if;
  if btrim(coalesce(p_text, '')) = '' then raise exception 'Write a response first.'; end if;
  update applications set response = jsonb_build_object('text', left(btrim(p_text), 4000), 'at', now()) where id = p_id;
  perform app_log(p_id, 'response');
end $$;

create or replace function public.can_decide_on_record(a public.applications) returns boolean
language sql stable as $$
  select a.status = 'review'
    and a.assessment is not null
    and coalesce(btrim(a.assessment->>'nature'), '') <> '' and coalesce(btrim(a.assessment->>'timeSince'), '') <> ''
    and coalesce(btrim(a.assessment->>'rehabilitation'), '') <> '' and coalesce(btrim(a.assessment->>'relevance'), '') <> ''
    and (a.response is not null or now() >= a.review_due)
$$;

create or replace function public.app_allowed_denial_reasons(p_id uuid) returns text[]
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'landlord'); out text[] := '{}'; recs text;
begin
  select coalesce(array_agg(x), '{}') into out from jsonb_array_elements_text(a.meets->'reasons') x;
  if a.status = 'review' and jsonb_array_length(a.records) > 0 then
    select string_agg(format('%s (%s)', r->>'offense', r->>'year'), ', ') into recs from jsonb_array_elements(a.records) r;
    out := array[btrim(format('After an individualized assessment of %s: %s', recs, coalesce(a.assessment->>'relevance', '')))] || out;
  end if;
  if exists (select 1 from applications o where o.listing_id = a.listing_id and o.status = 'leased' and o.id <> a.id) then
    out := out || 'The home was rented to an applicant who applied earlier.'::text;
  end if;
  return out;
end $$;

create or replace function public.adverse_action_notice(p_name text, p_address text, p_reasons text[]) returns text
language plpgsql stable security definer set search_path = public as $$
declare s app_settings := settings();
begin
  return concat_ws(E'\n',
    format('Notice of adverse action — %s', to_char(now(), 'YYYY-MM-DD')), '',
    format('Dear %s,', p_name), '',
    format('Your application for %s was not approved.', p_address), '',
    'Reasons:', (select string_agg('• ' || r, E'\n') from unnest(p_reasons) r), '',
    format('This decision was based in whole or in part on information in a consumer report from %s (%s, %s).', s.bureau_name, s.bureau_phone, s.bureau_site),
    format('%s did not make this decision and cannot tell you why it was made.', s.bureau_name), '',
    format('You have the right to a free copy of your report from %s if you ask within 60 days of this notice,', s.bureau_name),
    'and the right to dispute the accuracy or completeness of anything in it with the bureau.', '',
    'Sent through Lintel on behalf of the landlord. (Fair Credit Reporting Act; California Civil Code 1785.20.)');
end $$;

create or replace function public.app_deny(p_id uuid, p_reasons text[]) returns void
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'landlord'); allowed text[]; l listings;
begin
  if a.status not in ('submitted','conditional','cleared','review') then raise exception 'This application is already decided.'; end if;
  if coalesce(array_length(p_reasons, 1), 0) = 0 then raise exception 'Give at least one reason. The renter gets it in writing.'; end if;
  if a.status = 'review' and not can_decide_on_record(a) then
    raise exception 'Finish the individualized assessment and wait for the renter''s response or the end of the response window.';
  end if;
  allowed := app_allowed_denial_reasons(p_id);
  if not (p_reasons <@ allowed) then raise exception 'You can decline only for the listed reasons.'; end if;
  select * into l from listings where id = a.listing_id;
  update applications set status = 'denied', stopped_at = step_index(a.status, a.stopped_at),
    notice = adverse_action_notice(a.snapshot->>'name', l.address || ', ' || l.city, p_reasons)
  where id = p_id;
  perform app_log(p_id, 'denied');
end $$;

create or replace function public.app_approve(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'landlord');
begin
  if a.status not in ('conditional','cleared','review') then raise exception 'Give a conditional yes and finish or skip the background check first.'; end if;
  if exists (select 1 from listings where id = a.listing_id and status = 'rented') then raise exception 'This home is already rented.'; end if;
  update applications set status = 'approved' where id = p_id;
  perform app_log(p_id, 'approved');
end $$;

create or replace function public.app_sign_lease(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'renter'); l listings; s app_settings := settings(); amt numeric;
begin
  if a.status <> 'approved' then raise exception 'Only an approved application can sign a lease.'; end if;
  select * into l from listings where id = a.listing_id for update;
  if l.status = 'rented' then raise exception 'This home is already rented.'; end if;
  amt := round(l.rent * s.commission_rate, 2);
  update applications set status = 'leased', commission = jsonb_build_object('amount', amt, 'rate', s.commission_rate, 'paidBy', 'landlord') where id = p_id;
  update listings set status = 'rented' where id = l.id;
  insert into invoices (application_id, landlord_id, amount, rate) values (p_id, a.landlord_id, amt, s.commission_rate);
  perform app_log(p_id, 'leased');
end $$;

create or replace function public.app_withdraw(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a applications := app_get(p_id, 'renter');
begin
  if a.status in ('leased','denied','withdrawn') then return; end if;
  update applications set status = 'withdrawn', stopped_at = step_index(a.status, a.stopped_at) where id = p_id;
  perform app_log(p_id, 'withdrawn');
end $$;

-- Who may call what
do $$ declare f text; begin
  foreach f in array array['apply_to_listing(uuid)','app_conditional(uuid)','app_consent(uuid)','app_run_check(uuid)',
    'app_assess(uuid, jsonb)','app_respond(uuid, text)','app_allowed_denial_reasons(uuid)','app_deny(uuid, text[])',
    'app_approve(uuid)','app_sign_lease(uuid)','app_withdraw(uuid)'] loop
    execute format('revoke all on function public.%s from anon, public', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.adverse_action_notice(text, text, text[]) from anon, authenticated, public;

-- ---------------------------------------------------------------------------------------------
-- Messages: one thread per renter and listing. Landlord messages are checked for questions about
-- protected traits.
create table if not exists public.threads (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  renter_id uuid not null references auth.users(id) on delete cascade,
  landlord_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  unique (listing_id, renter_id)
);
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.threads(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
alter table public.threads enable row level security;
alter table public.messages enable row level security;
revoke all on public.threads, public.messages from anon, authenticated;
grant select on public.threads, public.messages to authenticated;
drop policy if exists "participants read threads" on public.threads;
create policy "participants read threads" on public.threads for select to authenticated
  using (renter_id = (select auth.uid()) or landlord_id = (select auth.uid()));
drop policy if exists "participants read messages" on public.messages;
create policy "participants read messages" on public.messages for select to authenticated
  using (exists (select 1 from public.threads t where t.id = thread_id
                 and (t.renter_id = (select auth.uid()) or t.landlord_id = (select auth.uid()))));

create or replace function public.send_message(p_listing uuid, p_thread uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t threads; l listings; f record;
begin
  if uid is null then raise exception 'Sign in to send messages.'; end if;
  if btrim(coalesce(p_body, '')) = '' then raise exception 'Write a message first.'; end if;
  if p_thread is not null then
    select * into t from threads where id = p_thread;
    if not found or uid not in (t.renter_id, t.landlord_id) then raise exception 'Conversation not found.'; end if;
  else
    select * into l from listings where id = p_listing and status = 'published';
    if not found then raise exception 'This home is not taking messages.'; end if;
    if l.owner_id = uid then raise exception 'Reply from your inbox.'; end if;
    insert into threads (listing_id, renter_id, landlord_id) values (l.id, uid, l.owner_id)
    on conflict (listing_id, renter_id) do update set last_message_at = threads.last_message_at
    returning * into t;
  end if;
  if uid = t.landlord_id then
    for f in select * from fair_housing_findings(p_body, 'message') loop
      raise exception 'Not sent: “%” asks about %. %', f.phrase, f.trait, f.why using errcode = 'check_violation';
    end loop;
  end if;
  insert into messages (thread_id, sender_id, body) values (t.id, uid, btrim(p_body));
  update threads set last_message_at = now() where id = t.id;
  return t.id;
end $$;
revoke all on function public.send_message(uuid, uuid, text) from anon, public;
grant execute on function public.send_message(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reviews of landlords, only from renters who signed a lease with them; reports to the Lintel team.
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references auth.users(id) on delete cascade,
  renter_id uuid not null references auth.users(id) on delete cascade,
  stars int not null check (stars between 1 and 5),
  body text not null default '' check (char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  unique (landlord_id, renter_id)
);
alter table public.reviews enable row level security;
revoke all on public.reviews from anon, authenticated;
grant select on public.reviews to anon, authenticated;
drop policy if exists "reviews are public" on public.reviews;
create policy "reviews are public" on public.reviews for select to anon, authenticated using (true);

create or replace function public.add_review(p_landlord uuid, p_stars int, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); new_id uuid;
begin
  if not exists (select 1 from applications where renter_id = uid and landlord_id = p_landlord and status = 'leased') then
    raise exception 'You can review a landlord after signing a lease with them.';
  end if;
  insert into reviews (landlord_id, renter_id, stars, body) values (p_landlord, uid, p_stars, left(coalesce(p_body, ''), 1000))
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.add_review(uuid, int, text) from anon, public;
grant execute on function public.add_review(uuid, int, text) to authenticated;

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users(id) on delete set null,
  target_type text not null check (target_type in ('listing','found_listing','profile','message','application')),
  target_id text not null check (char_length(target_id) <= 100),
  reason text not null check (char_length(btrim(reason)) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant insert on public.reports to authenticated;
drop policy if exists "anyone signed in can report" on public.reports;
create policy "anyone signed in can report" on public.reports for insert to authenticated with check (reporter_id = (select auth.uid()));

-- Internal helpers are not part of the API.
revoke all on function public.listings_guard() from anon, authenticated, public;
revoke all on function public.handle_new_user() from anon, authenticated, public;
revoke all on function public.sync_badges() from anon, authenticated, public;
