-- Guarantee: two active bookings for the same barber can never overlap,
-- bookings respect opening hours and shop boundaries, and cancelled slots reopen.
begin;
select plan(14);

-- Two shop owners: owner D has kedai-d (Haircut 30m, Ali & Bala, 09:00-18:00 daily),
-- owner E has kedai-e (Chong).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000d', 'owner-d@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'owner-e@example.test');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

select pg_temp.act_as('00000000-0000-0000-0000-00000000000d');
select create_shop('Kedai D', 'kedai-d') as shop_d \gset
insert into services (shop_id, name, duration_minutes, price_cents)
  values (:'shop_d', 'Haircut', 30, 3000) returning id as cut \gset
insert into staff (shop_id, display_name)
  values (:'shop_d', 'Ali') returning id as ali \gset
insert into staff (shop_id, display_name)
  values (:'shop_d', 'Bala') returning id as bala \gset
insert into opening_hours (shop_id, weekday, opens_at, closes_at)
  select :'shop_d', d, '09:00', '18:00' from generate_series(0, 6) as d;

select pg_temp.act_as('00000000-0000-0000-0000-00000000000e');
select create_shop('Kedai E', 'kedai-e') as shop_e \gset
insert into staff (shop_id, display_name)
  values (:'shop_e', 'Chong') returning id as chong \gset

-- Switch to anonymous visitor and compute test timestamps in Asia/Kuala_Lumpur.
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select ((current_date + 1) + time '10:00') at time zone 'Asia/Kuala_Lumpur' as ten \gset
select ((current_date + 1) + time '10:15') at time zone 'Asia/Kuala_Lumpur' as ten_fifteen \gset
select ((current_date + 1) + time '10:30') at time zone 'Asia/Kuala_Lumpur' as ten_thirty \gset
select ((current_date + 1) + time '11:00') at time zone 'Asia/Kuala_Lumpur' as eleven \gset
select ((current_date + 1) + time '17:45') at time zone 'Asia/Kuala_Lumpur' as five_forty_five \gset
select ((current_date - 1) + time '10:00') at time zone 'Asia/Kuala_Lumpur' as yesterday \gset

select lives_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Aina', 'aina@example.test') $$, :'cut', :'ali', :'ten'),
  'a customer can book a free slot');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Badrul', 'badrul@example.test') $$, :'cut', :'ali', :'ten'),
  'SL409', null, 'the same barber at the same time is rejected');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Cempaka', 'cempaka@example.test') $$, :'cut', :'ali', :'ten_fifteen'),
  'SL409', null, 'a booking that partly overlaps is rejected');

select lives_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Daud', 'daud@example.test') $$, :'cut', :'ali', :'ten_thirty'),
  'back-to-back booking is allowed');

select lives_ok(
  format($$ select book_slot('kedai-d', %L, null, %L, 'Ehsan', 'ehsan@example.test') $$, :'cut', :'ten'),
  'passing null as barber picks the other free barber when Ali is taken');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, null, %L, 'Farah', 'farah@example.test') $$, :'cut', :'ten'),
  'SL409', null, 'when both barbers are taken, anyone is rejected');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Gani', 'gani@example.test') $$, :'cut', :'ali', :'five_forty_five'),
  '22023', null, 'a booking that runs past closing fails');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Hana', 'hana@example.test') $$, :'cut', :'ali', :'yesterday'),
  '22023', null, 'a booking in the past fails');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Irfan', 'irfan@example.test') $$, :'cut', :'chong', :'eleven'),
  'SL409', null, 'booking shop E''s barber at shop D is rejected');

select is_empty(
  format($$ select 1 from available_slots('kedai-d', %L, current_date + 1) where starts_at = %L $$, :'cut', :'ten'),
  'available_slots() no longer returns the fully booked 10:00');

select isnt_empty(
  format($$ select 1 from available_slots('kedai-d', %L, current_date + 1) where starts_at = %L $$, :'cut', :'eleven'),
  'available_slots() still returns 11:00');

select is((select count(*)::int from bookings), 0,
  'anon sees 0 rows in bookings');

select throws_ok(
  format(
    $$ insert into bookings (shop_id, staff_id, service_id, customer_name, customer_email, starts_at, ends_at)
       values (%L, %L, %L, 'Sneaky', 'sneaky@example.test', %L, %L::timestamptz + interval '30 minutes') $$,
    :'shop_d', :'ali', :'cut', :'eleven', :'eleven'
  ),
  '42501', null, 'a direct insert into bookings as anon fails');

reset role;
update bookings set status = 'cancelled' where staff_id = :'ali' and starts_at = :'ten';

select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Jamil', 'jamil@example.test') $$, :'cut', :'ali', :'ten'),
  'after setting the 10:00 booking to cancelled, Ali can be booked at 10:00 again');

select * from finish();
rollback;
