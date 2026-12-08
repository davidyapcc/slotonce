-- Local demo data, loaded by `npx supabase db reset`. Never runs in production.
-- Sign in at /login as owner@slotonce.test / slotonce-demo

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values (
  '00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111',
  'authenticated', 'authenticated', 'owner@slotonce.test',
  extensions.crypt('slotonce-demo', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (
  gen_random_uuid(), '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111',
  '{"sub":"11111111-1111-1111-1111-111111111111","email":"owner@slotonce.test"}', 'email', now(), now(), now()
);

insert into public.shops (id, slug, name) values
  ('22222222-2222-2222-2222-222222222222', 'kedai-gunting-demo', 'Kedai Gunting Demo');
insert into public.memberships (shop_id, user_id, role) values
  ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'owner');

insert into public.staff (shop_id, display_name) values
  ('22222222-2222-2222-2222-222222222222', 'Ali'),
  ('22222222-2222-2222-2222-222222222222', 'Bala');

insert into public.services (shop_id, name, duration_minutes, price_cents, deposit_cents) values
  ('22222222-2222-2222-2222-222222222222', 'Haircut', 30, 3000, 0),
  ('22222222-2222-2222-2222-222222222222', 'Haircut + beard', 45, 4500, 1000),
  ('22222222-2222-2222-2222-222222222222', 'Kids cut', 20, 2000, 0);

-- Tuesday to Sunday, 10:00-13:00 and 14:00-20:00 (closed Mondays).
insert into public.opening_hours (shop_id, weekday, opens_at, closes_at)
select '22222222-2222-2222-2222-222222222222', d, t.opens, t.closes
from generate_series(0, 6) d
cross join (values (time '10:00', time '13:00'), (time '14:00', time '20:00')) t(opens, closes)
where d <> 1;

-- The token the Stripe webhook route presents to record_payment(). Local only:
-- in production, create it with a long random value (see README).
select vault.create_secret('local-dev-payments-token', 'payments_webhook_token');
