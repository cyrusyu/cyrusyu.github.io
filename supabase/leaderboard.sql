-- Summit Run leaderboard. Paste into Supabase: SQL Editor -> New query -> Run.
-- Safe to run again: it replaces the functions and keeps the scores.
--
-- Visitors use the public "anon" key, which can only:
--   * read the top 5 (leaderboard_top), and
--   * submit a run through submit_score(), which checks the name and time.
-- They cannot insert, edit or delete rows directly.

create table if not exists public.leaderboard (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 2 and 16),
  time_ms integer not null check (time_ms between 30000 and 900000),
  created_at timestamptz not null default now()
);
alter table public.leaderboard enable row level security;
revoke all on public.leaderboard from anon, authenticated;

-- Second line of defence behind the browser's filter: the plainest slurs and swears, matched
-- inside the name after undoing look-alike letters (0->o, 1->i, 3->e, 4->a, 5->s, 7->t, @->a, $->s)
-- and dropping everything that isn't a letter.
create or replace function public.name_is_clean(raw text) returns boolean
language sql immutable as $$
  select not exists (
    select 1
    from unnest(array[
      -- Only words that are never innocent inside another word (so not "spic" in "spicy" or
      -- "cock" in "Hitchcock"); the browser's filter handles those with an allow-list.
      'nigger','nigga','faggot','fagot','retard','chink','kike','tranny','wetback','beaner',
      'raghead','towelhead','fuck','fuk','shit','cunt','bitch','whore','slut','penis','vagina',
      'pussy','porn','nazi','hitler','kkk','jizz','wank','twat','molest','incest'
    ]) as word
    where regexp_replace(
            translate(lower(raw), '0134578@$!|', 'oieastbasii'),
            '[^a-z]', '', 'g'
          ) like '%' || word || '%'
  );
$$;

-- Adds a finished run, then keeps only the 5 fastest ever.
create or replace function public.submit_score(p_name text, p_time_ms integer)
returns void
language plpgsql security definer set search_path = public as $$
declare
  clean text := btrim(regexp_replace(p_name, '\s+', ' ', 'g'));
begin
  if clean !~ '^[A-Za-z0-9 _.-]{2,16}$' then raise exception 'bad name'; end if;
  if not public.name_is_clean(clean) then raise exception 'bad name'; end if;
  if p_time_ms is null or p_time_ms < 30000 or p_time_ms > 900000 then raise exception 'bad time'; end if;
  -- One submission every 10 s across everyone: enough for real players, useless for spam.
  if exists (select 1 from public.leaderboard where created_at > now() - interval '10 seconds') then
    raise exception 'slow down';
  end if;
  insert into public.leaderboard (name, time_ms) values (clean, p_time_ms);
  delete from public.leaderboard
  where id not in (select id from public.leaderboard order by time_ms, created_at limit 5);
end;
$$;
revoke all on function public.submit_score(text, integer) from public;
grant execute on function public.submit_score(text, integer) to anon;

create or replace view public.leaderboard_top with (security_invoker = false) as
  select name, time_ms from public.leaderboard order by time_ms, created_at limit 5;
grant select on public.leaderboard_top to anon;

-- The first three entries (only added if the board is empty).
insert into public.leaderboard (name, time_ms)
select * from (values ('Nina', 88230), ('Kkings', 92060), ('Julia', 123520)) as seed(name, time_ms)
where not exists (select 1 from public.leaderboard);
