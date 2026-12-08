-- Guarantee: shops can't see or change each other's private data, and only
-- owners can change their own shop's catalogue.
begin;
select plan(17);

-- Three users: Aisyah owns shop A, Ben owns shop B, Chen is staff at shop A.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'aisyah@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'ben@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'chen@example.test');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

create function pg_temp.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
end $$;

-- Set up both shops through the public API, as their owners.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select create_shop('Kedai A', 'kedai-a') as shop_a \gset
insert into services (shop_id, name, duration_minutes, price_cents, deposit_cents)
  values (:'shop_a', 'Haircut', 30, 3000, 1000);
insert into memberships (shop_id, user_id, role)
  values (:'shop_a', '00000000-0000-0000-0000-00000000000c', 'staff');

select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
select create_shop('Kedai B', 'kedai-b') as shop_b \gset

-- ---- Ben (owner of B) against shop A
select is((select count(*)::int from memberships where shop_id = :'shop_a'), 0,
  'an owner of another shop cannot see shop A memberships');
select is((select count(*)::int from memberships where shop_id = :'shop_b'), 1,
  'an owner sees their own shop memberships');
select throws_ok(
  format($$ insert into services (shop_id, name, duration_minutes, price_cents) values (%L, 'Fake', 30, 100) $$, :'shop_a'),
  '42501', null, 'an owner of another shop cannot add services to shop A');
select is_empty(
  format($$ update services set price_cents = 1 where shop_id = %L returning id $$, :'shop_a'),
  'an owner of another shop cannot change shop A prices');
select is_empty(
  format($$ delete from services where shop_id = %L returning id $$, :'shop_a'),
  'an owner of another shop cannot delete shop A services');
select is_empty(
  format($$ update shops set name = 'Hacked' where id = %L returning id $$, :'shop_a'),
  'an owner of another shop cannot rename shop A');
select throws_ok(
  format($$ insert into memberships (shop_id, user_id, role) values (%L, '00000000-0000-0000-0000-00000000000b', 'owner') $$, :'shop_a'),
  '42501', null, 'nobody can make themselves an owner of someone else''s shop');

-- ---- Chen (staff at A)
select pg_temp.act_as('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from memberships where shop_id = :'shop_a'), 2,
  'staff see their own shop memberships');
select throws_ok(
  format($$ insert into services (shop_id, name, duration_minutes, price_cents) values (%L, 'Staff special', 30, 100) $$, :'shop_a'),
  '42501', null, 'staff cannot add services');
select is_empty(
  format($$ update memberships set role = 'owner' where shop_id = %L and user_id = '00000000-0000-0000-0000-00000000000c' returning user_id $$, :'shop_a'),
  'staff cannot promote themselves to owner');

-- ---- Aisyah (owner of A)
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select isnt_empty(
  format($$ update services set price_cents = 3500 where shop_id = %L returning id $$, :'shop_a'),
  'an owner can change their own prices');
select throws_ok(
  $$ insert into shops (name, slug) values ('Sneaky', 'sneaky') $$,
  '42501', null, 'shops can only be created through create_shop()');

-- ---- Anonymous visitor
select pg_temp.act_as_anon();
select is((select count(*)::int from shops where slug in ('kedai-a', 'kedai-b')), 2,
  'anyone can read shops for the public booking page');
select is((select count(*)::int from services where shop_id = :'shop_a'), 1,
  'anyone can read active services');
select is((select count(*)::int from memberships), 0,
  'anonymous visitors cannot read memberships');
select throws_ok(
  $$ select create_shop('Anon shop', 'anon-shop') $$,
  '42501', null, 'anonymous visitors cannot create shops');
select throws_ok(
  format($$ insert into services (shop_id, name, duration_minutes, price_cents) values (%L, 'Anon', 30, 100) $$, :'shop_a'),
  '42501', null, 'anonymous visitors cannot write');

select * from finish();
rollback;
