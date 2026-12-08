-- Guarantee: a staff member is never booked twice for overlapping time.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'owner-d@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'owner-e@example.test');

-- Owner sets up a shop open every day 09:00-18:00 with two barbers.
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', true);
select create_shop('Kedai D', 'kedai-d') as shop \gset
insert into services (shop_id, name, duration_minutes, price_cents)
  values (:'shop', 'Haircut', 30, 3000) returning id as cut \gset
insert into staff (shop_id, display_name) values (:'shop', 'Ali') returning id as ali \gset
insert into staff (shop_id, display_name) values (:'shop', 'Bala') returning id as bala \gset
insert into opening_hours (shop_id, weekday, opens_at, closes_at)
  select :'shop', d, '09:00', '18:00' from generate_series(0, 6) d;

-- A second shop, to prove staff can't be mixed across shops.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2","role":"authenticated"}', true);
select create_shop('Kedai E', 'kedai-e') as other_shop \gset
insert into staff (shop_id, display_name) values (:'other_shop', 'Chong') returning id as chong \gset

-- Customers are anonymous.
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);

-- Tomorrow 10:00 in the shop's time zone.
select ((current_date + 1) + time '10:00') at time zone 'Asia/Kuala_Lumpur' as ten \gset

select lives_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Aina', 'aina@example.test') $$, :'cut', :'ali', :'ten'),
  'a customer can book a free slot');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Badrul', 'badrul@example.test') $$, :'cut', :'ali', :'ten'),
  'SL409', null, 'the same barber at the same time is rejected');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L::timestamptz + interval '15 minutes', 'Badrul', 'badrul@example.test') $$, :'cut', :'ali', :'ten'),
  'SL409', null, 'a partly overlapping booking is rejected');

select lives_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L::timestamptz + interval '30 minutes', 'Badrul', 'badrul@example.test') $$, :'cut', :'ali', :'ten'),
  'back-to-back bookings are allowed (10:00-10:30 then 10:30-11:00)');

select lives_ok(
  format($$ select book_slot('kedai-d', %L, null, %L, 'Chen', 'chen@example.test') $$, :'cut', :'ten'),
  '"anyone" picks the next free barber');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, null, %L, 'Dev', 'dev@example.test') $$, :'cut', :'ten'),
  'SL409', null, 'when every barber is taken, "anyone" is rejected too');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, null, ((current_date + 1) + time '17:45') at time zone 'Asia/Kuala_Lumpur', 'Eve', 'eve@example.test') $$, :'cut'),
  '22023', null, 'a booking that runs past closing time is rejected');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, null, now() - interval '1 hour', 'Fay', 'fay@example.test') $$, :'cut'),
  '22023', null, 'a booking in the past is rejected');

select throws_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Gus', 'gus@example.test') $$, :'cut', :'chong', :'ten'),
  'SL409', null, 'a barber from another shop cannot be booked');

select is(
  (select count(*)::int from available_slots('kedai-d', :'cut', current_date + 1)
   where starts_at = :'ten'::timestamptz),
  0, 'a fully booked time no longer shows as available');

select ok(
  (select count(*) > 0 from available_slots('kedai-d', :'cut', current_date + 1)
   where starts_at = :'ten'::timestamptz + interval '1 hour'),
  'free times still show as available');

select is((select count(*)::int from bookings), 0,
  'anonymous visitors cannot read bookings');

select throws_ok(
  format($$ insert into bookings (shop_id, staff_id, service_id, customer_name, customer_email, starts_at, ends_at)
            values (%L, %L, %L, 'Direct', 'd@example.test', %L, %L::timestamptz + interval '30 minutes') $$,
         :'shop', :'bala', :'cut', :'ten', :'ten'),
  '42501', null, 'bookings can only be made through book_slot()');

-- Cancelling frees the slot.
reset role;
update bookings set status = 'cancelled' where staff_id = :'ali' and starts_at = :'ten';
select set_config('role', 'anon', true);
select lives_ok(
  format($$ select book_slot('kedai-d', %L, %L, %L, 'Hana', 'hana@example.test') $$, :'cut', :'ali', :'ten'),
  'a cancelled booking frees its slot');

select * from finish();
rollback;
