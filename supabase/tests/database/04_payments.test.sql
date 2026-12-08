-- Guarantees: a payment confirms a booking exactly once, bookings only move
-- through allowed states, and unpaid holds release their slot.
begin;
select plan(16);

-- A known token for this test, whatever the seed set.
delete from vault.secrets where name = 'payments_webhook_token';
select vault.create_secret('test-token', 'payments_webhook_token');

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'owner-f@example.test');
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
select create_shop('Kedai F', 'kedai-f') as shop \gset
insert into services (shop_id, name, duration_minutes, price_cents, deposit_cents)
  values (:'shop', 'Cut + beard', 45, 4500, 1000) returning id as svc \gset
insert into staff (shop_id, display_name) values (:'shop', 'Ali') returning id as ali \gset
insert into opening_hours (shop_id, weekday, opens_at, closes_at)
  select :'shop', d, '09:00', '18:00' from generate_series(0, 6) d;

select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select ((current_date + 1) + time '10:00') at time zone 'Asia/Kuala_Lumpur' as ten \gset
select book_slot('kedai-f', :'svc', :'ali', :'ten', 'Aina', 'aina@example.test') as b1 \gset

reset role;
select is((select status::text from bookings where id = :'b1'), 'pending',
  'a service with a deposit starts as pending');
select ok((select hold_expires_at between now() + interval '34 minutes' and now() + interval '36 minutes' from bookings where id = :'b1'),
  'the hold lasts 35 minutes, longer than the 31-minute Checkout session');

-- ---- record_payment, called the way the webhook route calls it (as anon)
select set_config('role', 'anon', true);

select throws_ok(
  format($$ select record_payment('wrong-token', 'evt_x', 'checkout.session.completed', %L, 'cs_x', 1000) $$, :'b1'),
  '42501', null, 'a wrong token is refused');

select is(record_payment('test-token', 'evt_1', 'checkout.session.completed', :'b1', 'cs_1', 1000), 'confirmed',
  'a paid deposit confirms the booking');
select is(record_payment('test-token', 'evt_1', 'checkout.session.completed', :'b1', 'cs_1', 1000), 'duplicate',
  'replaying the same event is a no-op');
select is(record_payment('test-token', 'evt_2', 'checkout.session.completed', :'b1', 'cs_1', 1000), 'already_confirmed',
  'a second, different event for a confirmed booking changes nothing');

reset role;
select is((select count(*)::int from stripe_events where booking_id = :'b1'), 2,
  'each event id is stored once');
select is((select amount_paid_cents from bookings where id = :'b1'), 1000,
  'the amount paid is recorded');

select is((select count(*)::int from stripe_events), 2, 'sanity: only this test''s events exist');
select set_config('role', 'anon', true);
select throws_ok($$ select count(*) from stripe_events $$, '42501', null,
  'anonymous visitors cannot read payment events');
reset role;

-- ---- underpaid
select set_config('role', 'anon', true);
select book_slot('kedai-f', :'svc', :'ali', :'ten'::timestamptz + interval '1 hour', 'Ben', 'ben@example.test') as b2 \gset
select is(record_payment('test-token', 'evt_3', 'checkout.session.completed', :'b2', 'cs_3', 500), 'underpaid',
  'paying less than the deposit does not confirm');
reset role;

-- ---- hold expiry (fake the clock by moving the hold into the past)
update bookings set hold_expires_at = now() - interval '1 second' where id = :'b2';
select is(expire_holds(), 1, 'expire_holds() expires holds that ran out');
select is((select status::text from bookings where id = :'b2'), 'expired', 'the booking is now expired');

-- ---- late payment after expiry
select set_config('role', 'anon', true);
select is(record_payment('test-token', 'evt_4', 'checkout.session.completed', :'b2', 'cs_4', 1000), 'confirmed_late',
  'a late payment still confirms if the slot is free');

-- Someone else takes the slot of an expired, unpaid booking...
reset role;
update bookings set hold_expires_at = now() - interval '1 second', status = 'cancelled' where id = :'b2';
select set_config('role', 'anon', true);
select book_slot('kedai-f', :'svc', :'ali', :'ten'::timestamptz + interval '2 hours', 'Chen', 'chen@example.test') as b3 \gset
reset role;
update bookings set hold_expires_at = now() - interval '1 second' where id = :'b3';
select set_config('role', 'anon', true);
select book_slot('kedai-f', :'svc', :'ali', :'ten'::timestamptz + interval '2 hours', 'Dev', 'dev@example.test') as b4 \gset
-- ...then the first customer's payment arrives.
select is(record_payment('test-token', 'evt_5', 'checkout.session.completed', :'b3', 'cs_5', 1000), 'needs_refund',
  'a late payment for a slot someone else took is flagged for a refund');

-- ---- state machine
reset role;
select throws_ok(
  format($$ update bookings set status = 'pending' where id = %L $$, :'b1'),
  'SL412', null, 'a confirmed booking cannot go back to pending');

select * from finish();
rollback;
