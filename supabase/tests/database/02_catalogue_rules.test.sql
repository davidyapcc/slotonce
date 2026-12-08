-- Data rules the database enforces no matter which client writes.
begin;
select plan(7);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test');
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select create_shop('Kedai Rules', 'kedai-rules') as shop \gset

select throws_ok(
  format($$ insert into services (shop_id, name, duration_minutes, price_cents, deposit_cents) values (%L, 'Cut', 30, 1000, 2000) $$, :'shop'),
  '23514', null, 'a deposit cannot be larger than the price');
select throws_ok(
  format($$ insert into services (shop_id, name, duration_minutes, price_cents) values (%L, 'Blink', 0, 1000) $$, :'shop'),
  '23514', null, 'a service must last at least 5 minutes');
select throws_ok(
  $$ select create_shop('Bad slug', 'Bad Slug!') $$,
  '23514', null, 'slugs are lowercase letters, digits and hyphens');
select throws_ok(
  $$ select create_shop('Kedai Rules 2', 'kedai-rules') $$,
  '23505', null, 'slugs are unique');
select throws_ok(
  $$ select create_shop('Moon', 'moon-base', 'Moon/Crater') $$,
  '22023', null, 'the time zone must be a real one');

insert into opening_hours (shop_id, weekday, opens_at, closes_at)
  values (:'shop', 1, '09:00', '13:00');
select throws_ok(
  format($$ insert into opening_hours (shop_id, weekday, opens_at, closes_at) values (%L, 1, '12:00', '18:00') $$, :'shop'),
  '23P01', null, 'opening hours on the same day cannot overlap');
select lives_ok(
  format($$ insert into opening_hours (shop_id, weekday, opens_at, closes_at) values (%L, 1, '14:00', '18:00') $$, :'shop'),
  'a day can have a lunch break');

select * from finish();
rollback;
