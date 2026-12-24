-- Guarantee: deposit bookings are held as pending, webhook payments are
-- authenticated and idempotent, stale holds expire safely, and booking status
-- transitions are strictly enforced.
begin;
select plan(26);

delete from vault.secrets where name = 'payments_webhook_token';
select vault.create_secret('test-token', 'payments_webhook_token');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000f', 'owner-f@example.test');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

select pg_temp.act_as('00000000-0000-0000-0000-00000000000f');
select create_shop('Kedai F', 'kedai-f') as shop_f \gset
insert into services (shop_id, name, duration_minutes, price_cents, deposit_cents)
  values (:'shop_f', 'Haircut + beard', 30, 4500, 1000) returning id as deposit_cut \gset
insert into staff (shop_id, display_name)
  values (:'shop_f', 'Ali') returning id as ali \gset
insert into opening_hours (shop_id, weekday, opens_at, closes_at)
  select :'shop_f', d, '09:00', '18:00' from generate_series(0, 6) as d;

select ((current_date + 1) + time '10:00') at time zone 'Asia/Kuala_Lumpur' as ten \gset
select ((current_date + 1) + time '11:00') at time zone 'Asia/Kuala_Lumpur' as eleven \gset
select ((current_date + 1) + time '12:00') at time zone 'Asia/Kuala_Lumpur' as twelve \gset
select ((current_date + 1) + time '13:00') at time zone 'Asia/Kuala_Lumpur' as thirteen \gset
select ((current_date + 1) + time '14:00') at time zone 'Asia/Kuala_Lumpur' as fourteen \gset

-- 1-2. Deposit service books as pending with a ~35 minute hold.
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select book_slot('kedai-f', :'deposit_cut', :'ali', :'ten', 'Aina', 'aina@example.test') as b1 \gset

reset role;
select is(
  (select status::text from public.bookings where id = :'b1'),
  'pending',
  'deposit service books as pending'
);
select ok(
  (select hold_expires_at between now() + interval '34 minutes' and now() + interval '36 minutes'
   from public.bookings where id = :'b1'),
  'hold_expires_at is between 34 and 36 minutes from now'
);

-- 3. Wrong webhook token rejected.
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  format($$ select public.record_payment('wrong-token', 'evt_bad', 'checkout.session.completed', %L, 'cs_bad', 1000) $$, :'b1'),
  '42501', null, 'wrong token throws 42501'
);

-- 4-8. First valid payment confirms the booking and persists payment fields.
select is(
  public.record_payment('test-token', 'evt_1', 'checkout.session.completed', :'b1', 'cs_1', 1000),
  'confirmed',
  'first record_payment returns confirmed'
);

reset role;
select is(
  (select status::text from public.bookings where id = :'b1'),
  'confirmed',
  'booking status becomes confirmed'
);
select is(
  (select amount_paid_cents from public.bookings where id = :'b1'),
  1000,
  'amount_paid_cents is 1000'
);
select ok(
  (select paid_at is not null from public.bookings where id = :'b1'),
  'paid_at is populated'
);
select is(
  (select stripe_checkout_session_id from public.bookings where id = :'b1'),
  'cs_1',
  'stripe_checkout_session_id is stored'
);

-- 9-11. Idempotency and duplicate handling.
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(
  public.record_payment('test-token', 'evt_1', 'checkout.session.completed', :'b1', 'cs_1', 1000),
  'duplicate',
  'replaying same event ID returns duplicate'
);
select is(
  public.record_payment('test-token', 'evt_2', 'checkout.session.completed', :'b1', 'cs_2', 1000),
  'already_confirmed',
  'different event ID for already-confirmed booking returns already_confirmed'
);

reset role;
select is(
  (select count(*)::int from public.stripe_events where booking_id = :'b1'),
  2,
  'exactly 2 stripe_events rows exist for that booking'
);

-- 12. anon cannot read stripe_events directly.
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  'select * from public.stripe_events',
  '42501', null, 'anon reading stripe_events throws 42501'
);

-- 13. Non-existent booking UUID returns unknown_booking.
select is(
  public.record_payment('test-token', 'evt_unknown', 'checkout.session.completed', '99999999-9999-9999-9999-999999999999', 'cs_unknown', 1000),
  'unknown_booking',
  'non-existent booking returns unknown_booking'
);

-- 14-15. Underpayment leaves booking pending.
select book_slot('kedai-f', :'deposit_cut', :'ali', :'eleven', 'Badrul', 'badrul@example.test') as b2 \gset
select is(
  public.record_payment('test-token', 'evt_under', 'checkout.session.completed', :'b2', 'cs_under', 500),
  'underpaid',
  'paying 500 cents on a 1000 deposit returns underpaid'
);

reset role;
select is(
  (select status::text from public.bookings where id = :'b2'),
  'pending',
  'underpaid booking stays pending'
);

-- 16-20. Expired hold frees slot, expire_holds marks it expired, late payment confirms if slot still free.
update public.bookings set hold_expires_at = now() - interval '1 minute' where id = :'b2';

select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select isnt_empty(
  format($$ select 1 from public.available_slots('kedai-f', %L, current_date + 1) where starts_at = %L $$, :'deposit_cut', :'eleven'),
  'available_slots() shows the slot again once hold_expires_at has passed'
);

reset role;
select is(
  public.expire_holds(),
  1,
  'expire_holds() returns 1 for the backdated hold'
);
select is(
  (select status::text from public.bookings where id = :'b2'),
  'expired',
  'expire_holds() sets booking status to expired'
);

select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(
  public.record_payment('test-token', 'evt_late', 'checkout.session.completed', :'b2', 'cs_late', 1000),
  'confirmed_late',
  'paying an expired booking when slot is free returns confirmed_late'
);

reset role;
select is(
  (select status::text from public.bookings where id = :'b2'),
  'confirmed',
  'confirmed_late booking status becomes confirmed'
);

-- 21-22. Stale hold is auto-expired by a new book_slot(); late payment for old booking needs refund.
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select book_slot('kedai-f', :'deposit_cut', :'ali', :'twelve', 'Cempaka', 'cempaka@example.test') as b3 \gset

reset role;
update public.bookings set hold_expires_at = now() - interval '1 minute' where id = :'b3';

select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok(
  format($$ select public.book_slot('kedai-f', %L, %L, %L, 'Daud', 'daud@example.test') $$, :'deposit_cut', :'ali', :'twelve'),
  'a second customer can book over a stale hold (auto-expired)'
);
select is(
  public.record_payment('test-token', 'evt_refund', 'checkout.session.completed', :'b3', 'cs_refund', 1000),
  'needs_refund',
  'paying the overwritten expired booking returns needs_refund'
);

-- 23-26. Booking transition trigger and paying a cancelled booking.
reset role;
select throws_ok(
  format($$ update public.bookings set status = 'pending' where id = %L $$, :'b1'),
  'SL412', null, 'confirmed -> pending throws SL412'
);
select lives_ok(
  format($$ update public.bookings set status = 'completed' where id = %L $$, :'b1'),
  'confirmed -> completed succeeds'
);
select throws_ok(
  format($$ update public.bookings set status = 'cancelled' where id = %L $$, :'b1'),
  'SL412', null, 'completed -> cancelled throws SL412'
);

select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select book_slot('kedai-f', :'deposit_cut', :'ali', :'thirteen', 'Ehsan', 'ehsan@example.test') as b4 \gset

reset role;
update public.bookings set status = 'cancelled' where id = :'b4';

select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(
  public.record_payment('test-token', 'evt_cancelled', 'checkout.session.completed', :'b4', 'cs_cancelled', 1000),
  'needs_refund',
  'paying a cancelled booking returns needs_refund'
);

select * from finish();
rollback;
