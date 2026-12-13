-- Core tables: profiles, renter profiles, verifications, listings, storage, found and saved listings.
\set ON_ERROR_STOP 1

-- Profiles
begin;
do $$
declare a uuid := new_user('a@example.com'); b uuid := new_user('b@example.com'); n int;
begin
  assert (select count(*) from profiles where id in (a, b)) = 2, 'a profile is created for each new user';
  perform test_as(a);
  update profiles set display_name = 'Ana' where id = a;
  update profiles set display_name = 'Hacked' where id = b;
  assert fails(format('update profiles set identity_verified = true where id = %L', a)), 'badges cannot be self-set';
  perform test_reset();
  assert (select display_name from profiles where id = a) = 'Ana', 'own profile is editable';
  assert (select display_name from profiles where id = b) = '', 'another profile is not';
  perform test_as(null);
  assert (select count(*) from profiles) = 2, 'public profiles are readable by anyone';
end $$;
rollback;

-- Renter profiles are private
begin;
do $$
declare a uuid := new_user('a@example.com'); b uuid := new_user('b@example.com');
begin
  perform test_as(a);
  insert into renter_profiles (user_id, full_name, monthly_income) values (a, 'Ana Lee', 9000);
  assert fails(format('insert into renter_profiles (user_id, full_name) values (%L, %L)', b, 'x')), 'cannot create a renter profile for someone else';
  perform test_as(b);
  assert (select count(*) from renter_profiles) = 0, 'another user sees no renter profiles';
  perform test_as(null);
  assert fails('select 1 from renter_profiles'), 'anon has no access to renter profiles';
end $$;
rollback;

-- Verifications: read own, write only through demo_verify while demo mode is on
begin;
do $$
declare a uuid := new_user('a@example.com'); b uuid := new_user('b@example.com'); s int;
begin
  perform test_as(a);
  assert fails(format('insert into verifications (user_id, kind, status) values (%L, %L, %L)', a, 'identity', 'verified')), 'cannot write verifications directly';
  perform demo_verify('identity');
  perform demo_verify('credit');
  select (detail->>'score')::int into s from verifications where user_id = a and kind = 'credit';
  assert s between 300 and 850, 'demo credit gives a score';
  assert fails('select demo_verify(''income'')'), 'income needs a stated monthly income first';
  insert into renter_profiles (user_id, monthly_income) values (a, 8000);
  perform demo_verify('income');
  assert (select (detail->>'monthly_income')::numeric from verifications where user_id = a and kind = 'income') = 8000, 'income verification records the amount';
  perform test_as(b);
  assert (select count(*) from verifications) = 0, 'cannot read others verifications';
  perform test_reset();
  assert (select identity_verified from profiles where id = a), 'identity badge follows verification';
  update app_settings set demo_checks = false;
  perform test_as(b);
  assert fails('select demo_verify(''identity'')'), 'demo verification is off when demo mode is off';
end $$;
rollback;

-- Listings: drafts, publish checks, visibility
begin;
do $$
declare o uuid := new_user('owner@example.com'); x uuid := new_user('x@example.com'); l uuid;
begin
  perform test_as(o);
  insert into listings (title, address, rent, deposit, app_fee, description) values ('Bright 1BR', '1 Oak St', 3000, 3000, 30, 'Quiet street.') returning id into l;
  perform test_as(null);
  assert (select count(*) from listings) = 0, 'drafts are private';
  perform test_as(o);
  assert fails(format('update listings set status = %L where id = %L', 'published', l)), 'unverified owner cannot publish';
  perform demo_verify('identity'); perform demo_verify('ownership');
  assert fails(format('update listings set status = %L where id = %L', 'published', l)), 'commitments are required';
  update listings set attest = '{"fairHousing":true,"vouchers":true,"oneYearLease":true,"registry":true}' where id = l;
  update listings set deposit = 3001 where id = l;
  assert fails(format('update listings set status = %L where id = %L', 'published', l)), 'deposit over one month is refused';
  update listings set deposit = 3000, description = 'Great for a single professional, no kids.' where id = l;
  assert fails(format('update listings set status = %L where id = %L', 'published', l)), 'discriminatory wording is refused';
  update listings set description = 'Quiet street near Caltrain.', app_fee = 70 where id = l;
  assert fails(format('update listings set status = %L where id = %L', 'published', l)), 'screening fee over the cap is refused';
  update listings set app_fee = 30, min_credit = 900 where id = l;
  assert fails(format('update listings set status = %L where id = %L', 'published', l)), 'credit floor over 850 is refused';
  update listings set min_credit = 650 where id = l;
  update listings set status = 'published' where id = l;
  assert fails(format('update listings set description = %L where id = %L', 'No Section 8', l)), 'a published listing stays checked on edit';
  update listings set deposit = 6000 where id = l and false; -- no-op
  assert fails(format('update listings set deposit = 6000 where id = %L', l)), 'deposit 2x needs small landlord';
  update listings set deposit = 6000, small_landlord = true where id = l;
  perform test_as(x);
  update listings set title = 'Mine now' where id = l;
  
  perform test_as(null);
  assert (select count(*) from listings where id = l) = 1, 'published listings are public';
  assert (select title from listings where id = l) = 'Bright 1BR', 'title unchanged by other user';
  assert fails(format('insert into listings (title, owner_id) values (%L, %L)', 'x', o)), 'anon cannot create listings';
end $$;
rollback;

-- Storage: uploads only into your own folder
begin;
do $$
declare a uuid := new_user('a@example.com'); b uuid := new_user('b@example.com');
begin
  perform test_as(a);
  insert into storage.objects (bucket_id, name) values ('listing-photos', a::text || '/l1/cover.jpg');
  insert into storage.objects (bucket_id, name) values ('avatars', a::text || '/me.jpg');
  assert fails(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'listing-photos', b::text || '/l1/x.jpg')), 'cannot upload into another users folder';
  assert fails(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'listing-photos', 'x.jpg')), 'cannot upload outside a folder';
  perform test_as(b);
  delete from storage.objects where bucket_id = 'listing-photos';
  perform test_reset();
  assert (select count(*) from storage.objects) = 2, 'cannot delete another users photos';
end $$;
rollback;

-- Found listings and saved items
begin;
do $$
declare a uuid := new_user('a@example.com'); b uuid := new_user('b@example.com');
begin
  perform test_as(a);
  insert into found_listings (url, title, rent, city) values ('https://www.facebook.com/marketplace/item/1/', 'Room', 1800, 'Palo Alto');
  assert fails('insert into found_listings (url, title, rent, city) values (''javascript:alert(1)'', ''x'', 1, ''Palo Alto'')'), 'link must be https';
  insert into saved_listings (item_id) values (gen_random_uuid());
  perform test_as(b);
  assert (select count(*) from saved_listings) = 0, 'saved homes are private';
  perform test_as(null);
  assert (select count(*) from found_listings) = 1, 'found listings are public';
  assert fails('insert into found_listings (url, title, rent, city) values (''https://x.org'', ''x'', 1, ''Palo Alto'')'), 'anon cannot add found listings';
  assert (select count(*) from app_settings) = 1, 'settings readable';
  perform test_as(a);
  assert fails('update app_settings set demo_checks = false'), 'users cannot change settings';
end $$;
rollback;
