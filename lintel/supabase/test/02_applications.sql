-- Applications move only in the legal order, landlords see only the snapshot, messages are checked.
\set ON_ERROR_STOP 1

-- Fixtures (as postgres): a verified landlord with a published listing, and renters.
create or replace function fx_landlord(email text, rent numeric default 3000) returns table (landlord uuid, listing uuid)
language plpgsql as $$
declare o uuid := new_user(email); l uuid;
begin
  insert into verifications (user_id, kind, status, verified_at) values (o, 'identity', 'verified', now()), (o, 'ownership', 'verified', now());
  insert into listings (owner_id, title, address, rent, deposit, description, cats, max_occupants, status, attest)
  values (o, 'Bright 1BR', '1 Oak St', rent, rent, 'Quiet street.', true, 2, 'published',
          '{"fairHousing":true,"vouchers":true,"oneYearLease":true,"registry":true}') returning id into l;
  return query select o, l;
end $$;
create or replace function fx_renter(email text, income numeric default 9000, score int default 720, verified boolean default true) returns uuid
language plpgsql as $$
declare r uuid := new_user(email);
begin
  insert into renter_profiles (user_id, full_name, email, monthly_income, employer, occupants, move_in, lifestyle, share)
  values (r, initcap(split_part(email, '@', 1)), email, income, 'Engineering intern', 1, '2027-01-05',
          '{"schedule":"Night owl","about":"Quiet and tidy","social":"Quiet"}', '{"schedule":true}');
  if verified then
    insert into verifications (user_id, kind, status, detail, verified_at) values
      (r, 'identity', 'verified', '{}', now()),
      (r, 'credit', 'verified', jsonb_build_object('score', score, 'bureau', 'Demo Screening Bureau'), now()),
      (r, 'income', 'verified', jsonb_build_object('monthly_income', income), now());
  end if;
  return r;
end $$;

-- Applying: verification required; snapshot holds only shared fields; landlord reads via snapshot only
begin;
do $$
declare f record; r uuid; u uuid; x uuid; a uuid; snap jsonb;
begin
  select * into f from fx_landlord('l@example.com');
  r := fx_renter('rita@example.com'); u := fx_renter('una@example.com', verified => false); x := new_user('x@example.com');
  perform test_as(u);
  assert fails(format('select apply_to_listing(%L)', f.listing)), 'unverified renter cannot apply';
  perform test_as(f.landlord);
  assert fails(format('select apply_to_listing(%L)', f.listing)), 'landlord cannot apply to own listing';
  perform test_as(r);
  a := apply_to_listing(f.listing);
  assert apply_to_listing(f.listing) = a, 'applying twice returns the same application';
  assert fails(format('update applications set status = %L where id = %L', 'approved', a)), 'renter cannot change status directly';
  assert fails(format('insert into applications (listing_id, renter_id, landlord_id, snapshot, meets) values (%L, %L, %L, %L, %L)', f.listing, r, f.landlord, '{}', '{}')), 'no direct inserts';
  perform test_as(f.landlord);
  select snapshot into snap from applications where id = a;
  assert snap->>'name' = 'Rita', 'landlord sees the name';
  assert (snap->>'creditScore')::int = 720 and (snap->>'monthlyIncome')::numeric = 9000, 'landlord sees verified results';
  assert snap->'optional' = '{"schedule": "Night owl"}'::jsonb, 'only shared optional fields';
  assert not (snap ? 'email') and not (snap ? 'budget'), 'no private fields';
  assert (select count(*) from renter_profiles) = 0, 'landlord cannot read renter profiles';
  assert (select count(*) from verifications) = 2, 'landlord sees only own verifications';
  assert (select (meets->>'meets')::boolean from applications where id = a), 'meets standards computed';
  perform test_as(x);
  assert (select count(*) from applications) = 0, 'strangers see no applications';
  assert fails(format('select app_conditional(%L)', a)), 'strangers cannot act';
end $$;
rollback;

-- Order received, consent, background check, assessment, response window, denial reasons, notice
begin;
do $$
declare f record; r1 uuid; r2 uuid; r3 uuid; a1 uuid; a2 uuid; a3 uuid; reasons text[]; n text;
begin
  select * into f from fx_landlord('l@example.com', 3000);
  r1 := fx_renter('first@example.com'); r2 := fx_renter('second@example.com'); r3 := fx_renter('low@example.com', income => 5000);
  perform test_as(r1); a1 := apply_to_listing(f.listing);
  perform pg_sleep(0.01);
  perform test_as(r2); a2 := apply_to_listing(f.listing);
  perform pg_sleep(0.01);
  perform test_as(r3); a3 := apply_to_listing(f.listing);
  perform test_as(f.landlord);
  assert fails(format('select app_conditional(%L)', a2)), 'cannot skip an earlier qualified applicant';
  assert fails(format('select app_approve(%L)', a1)), 'cannot approve straight from submitted';
  assert app_allowed_denial_reasons(a1) = '{}', 'a qualified applicant has no denial reasons yet';
  assert fails(format('select app_deny(%L, %L)', a1, '{Just because}')), 'free-text reasons are refused';
  perform app_conditional(a1);
  assert fails(format('select app_run_check(%L)', a1)), 'check needs consent';
  perform test_as(r1); perform app_consent(a1);
  perform test_reset();
  insert into screening_results (application_id, records) values (a1, '[{"offense":"DUI","year":2016,"outcome":"conviction"},{"offense":"Theft","year":2012,"outcome":"arrest"},{"offense":"Trespass","year":2009,"outcome":"conviction","juvenile":true}]');
  perform test_as(f.landlord);
  perform app_run_check(a1);
  assert (select status from applications where id = a1) = 'review', 'a considerable record goes to review';
  assert (select jsonb_array_length(records) from applications where id = a1) = 1, 'arrests and juvenile records are dropped';
  assert (select excluded_count from applications where id = a1) = 2, 'excluded count kept';
  assert fails(format('select app_deny(%L, %L)', a1, array[(app_allowed_denial_reasons(a1))[1]])), 'cannot deny before assessment';
  perform app_assess(a1, '{"nature":"Single DUI","timeSince":"10 years","rehabilitation":"Program done","relevance":"Shows a risk to other residents"}');
  assert fails(format('select app_deny(%L, %L)', a1, array[(app_allowed_denial_reasons(a1))[1]])), 'cannot deny before response or window end';
  perform test_as(r1); perform app_respond(a1, 'I completed a program in 2017.');
  perform test_as(f.landlord);
  reasons := app_allowed_denial_reasons(a1);
  assert reasons[1] like 'After an individualized assessment of DUI (2016)%', 'record reason offered';
  perform app_deny(a1, array[reasons[1]]);
  perform test_as(r1);
  select notice into n from applications where id = a1;
  assert n like '%did not make this decision%' and n like '%60 days%' and n like '%1 Oak St%', 'notice has the required parts';
  -- low-income applicant: reasons from standards
  perform test_as(f.landlord);
  assert app_allowed_denial_reasons(a3) @> array['Monthly income is below 3× the renter’s share of rent.'], 'standards reason offered';
  -- a2: no record -> cleared -> approve -> lease
  perform app_conditional(a2);
  perform test_as(r2); perform app_consent(a2);
  perform test_as(f.landlord); perform app_run_check(a2);
  assert (select status from applications where id = a2) = 'cleared', 'no records clears';
  perform app_approve(a2);
  perform test_as(r1);
  assert fails(format('select app_sign_lease(%L)', a2)), 'only the renter signs their lease';
  perform test_as(r2); perform app_sign_lease(a2);
  perform test_as(f.landlord);
  assert (select status from listings where id = f.listing) = 'rented', 'listing marked rented';
  assert (select amount from invoices where application_id = a2) = 240, 'commission invoice is 8% of rent';
  assert app_allowed_denial_reasons(a3) @> array['The home was rented to an applicant who applied earlier.'], 'earlier-applicant reason after lease';
  assert (select count(*) from application_events where application_id = a2) >= 5, 'history recorded';
  perform test_as(r3);
  assert (select count(*) from invoices) = 0, 'renters never see invoices';
end $$;
rollback;

-- Messages and reviews
begin;
do $$
declare f record; r uuid; x uuid; t uuid; a uuid;
begin
  select * into f from fx_landlord('l@example.com');
  r := fx_renter('rita@example.com'); x := new_user('x@example.com');
  perform test_as(r);
  t := send_message(f.listing, null, 'Hi! Could I see it Tuesday at 5?');
  assert send_message(f.listing, null, 'Also, is parking included?') = t, 'same thread reused';
  perform test_as(f.landlord);
  assert fails(format('select send_message(null, %L, %L)', t, 'Sure. Do you have kids?')), 'landlord protected-trait question refused';
  perform send_message(null, t, 'Tuesday at 5 works. How many people will live there?');
  assert (select count(*) from messages where thread_id = t) = 3, 'landlord sees the thread';
  perform test_as(x);
  assert (select count(*) from messages) = 0, 'outsiders see nothing';
  assert fails(format('select send_message(null, %L, %L)', t, 'hello')), 'outsiders cannot post';
  perform test_as(r);
  assert fails(format('select add_review(%L, 5, %L)', f.landlord, 'Great')), 'no review without a lease';
  a := apply_to_listing(f.listing);
  perform test_as(f.landlord); perform app_conditional(a); perform app_approve(a);
  perform test_as(r); perform app_sign_lease(a);
  perform add_review(f.landlord, 5, 'Responsive and fair.');
  assert fails(format('select add_review(%L, 4, %L)', f.landlord, 'again')), 'one review per landlord';
  perform test_as(null);
  assert (select count(*) from reviews) = 1, 'reviews are public';
  perform test_as(r);
  insert into reports (target_type, target_id, reason) values ('listing', f.listing, 'Asked about my religion');
  assert fails('select 1 from reports'), 'reports are not readable by users';
end $$;
rollback;
