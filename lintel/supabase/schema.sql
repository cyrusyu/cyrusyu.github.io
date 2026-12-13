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
    errs := errs || 'California limits the deposit to one month''s rent (two only for small landlords).';
  end if;
  if l.app_fee > s.app_fee_cap then errs := errs || format('California caps screening fees at $%s.', s.app_fee_cap); end if;
  if l.min_credit not between 300 and 850 then errs := errs || 'Minimum credit score must be between 300 and 850.'; end if;
  if not (l.income_multiple > 0 and l.income_multiple <= 3) then errs := errs || 'Income requirement can be at most 3x rent.'; end if;
  if l.max_occupants < 1 then errs := errs || 'Set how many people can live here.'; end if;
  if coalesce(array_length(l.photos, 1), 0) > 10 then errs := errs || 'Use at most 10 photos.'; end if;
  if not (coalesce((l.attest->>'fairHousing')::boolean, false) and coalesce((l.attest->>'vouchers')::boolean, false)
          and coalesce((l.attest->>'oneYearLease')::boolean, false) and coalesce((l.attest->>'registry')::boolean, false)) then
    errs := errs || 'Confirm every statement under "Your commitments".';
  end if;
  for f in select * from fair_housing_findings(l.title || E'\n' || l.description, 'listing') loop
    errs := errs || format('Rewrite "%s": %s', f.phrase, f.why);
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
