# 0002. One shared schema, isolated by Row Level Security

- Status: accepted
- Date: 2026-12-08

## Context

Slotonce is multi-tenant: many shops share one deployment. A barber at one
shop must never see another shop's members, bookings or customers, and only a
shop's owners may change its prices and hours. The app talks to Postgres
through Supabase, so the browser and server both hold a user token, not a
database superuser.

## Options

1. **Shared schema, tenant checks in application code.** Simple tables, but
   every query must remember `where shop_id = ...`. One missed filter leaks
   data, and nothing in the database stops it.
2. **Schema (or database) per tenant.** Strong isolation, but migrations run
   N times, cross-tenant reporting is painful, and Supabase's API exposes
   schemas explicitly, so it fights the platform.
3. **Shared schema, Row Level Security.** Every tenant-owned row carries
   `shop_id`; Postgres policies decide access from the caller's membership.

## Decision

Option 3. Every table in `public` has RLS enabled (a pgTAP test fails if a
new table forgets). Access is driven by `memberships (shop_id, user_id, role)`:

- Catalogue tables (shops, staff, services, opening hours) are **publicly
  readable**, because the public booking page shows them. Only **owners**
  write them.
- Private tables (memberships now, bookings and customers later) are
  readable only by members of that shop.
- Shops are created only through `create_shop()`, which inserts the shop and
  the owner membership in one transaction, so no shop ever exists without an
  owner.
- Policies call `is_shop_member()` / `is_shop_owner()`, which are
  `SECURITY DEFINER` with an empty `search_path`. This avoids policy
  recursion on `memberships` and stops callers shadowing objects. They are
  wrapped in `(select ...)` so Postgres evaluates them once per statement,
  not once per row.
- The Next.js app has **no service-role key**. Every query runs as the signed-in
  user, so a bug in the app cannot bypass the policies.

## Consequences

- Isolation is enforced even if a future client (mobile app, script) talks to
  the API directly.
- Policies are code that can be wrong, so they are tested:
  `supabase/tests/database/01_tenant_isolation.test.sql` acts as three users
  and asserts what each can and cannot read or write. Breaking a policy makes
  CI fail (checked by temporarily replacing a policy with `using (true)`).
- Public catalogue reads mean a shop's service list and staff names are not
  secret. That matches how booking pages work.
