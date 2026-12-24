# Slotonce

Bookings for barbers and small service shops, built on **Next.js** and
**Supabase**. The name is the promise: every slot is booked once.

The interesting part is not the UI. Each rule that matters (no double
bookings, shops can't see each other's data, a payment confirms a booking
exactly once) is **enforced by Postgres** and **proven by a test in CI**.

> Status: day 3 of a 5-day build. Accounts, shops, tenant isolation, availability, booking,
> payments, webhooks, the booking state machine, and hold expiry work.
> The live queue board and reminders are next. See [Roadmap](#roadmap).

## Guarantees

| Guarantee | Enforced by | Proven by | Status |
|---|---|---|---|
| Shops can't see or change each other's private data | Row Level Security on every table, keyed on shop membership ([ADR 0002](docs/decisions/0002-shared-schema-with-rls.md)) | [`01_tenant_isolation.test.sql`](supabase/tests/database/01_tenant_isolation.test.sql) acts as 3 users and checks every read and write | ✅ |
| Every table has RLS switched on | Migrations | [`00_helpers.test.sql`](supabase/tests/database/00_helpers.test.sql) fails if any `public` table has RLS off | ✅ |
| A shop never exists without an owner | `create_shop()` inserts shop + owner membership in one transaction; direct inserts are revoked | pgTAP | ✅ |
| Prices, durations, slugs, time zones and opening hours are valid | CHECK and exclusion constraints | [`02_catalogue_rules.test.sql`](supabase/tests/database/02_catalogue_rules.test.sql) | ✅ |
| No double booking, even under concurrent requests | Exclusion constraint on (staff, time range) ([ADR 0001](docs/decisions/0001-exclusion-constraint.md)) | [`03_no_double_booking.test.sql`](supabase/tests/database/03_no_double_booking.test.sql) + [`concurrent-booking.test.ts`](tests/integration/concurrent-booking.test.ts) fires 50 parallel booking attempts, 1 wins (got 50 without the constraint) | ✅ |
| A payment confirms a booking once | Stripe signature check, Vault capability token (`PAYMENTS_WEBHOOK_TOKEN`), `stripe_events` PK + `record_payment()` ([ADR 0005](docs/decisions/0005-webhook-idempotency.md)) | [`04_payments.test.sql`](supabase/tests/database/04_payments.test.sql) + [`stripe-webhook.test.ts`](tests/integration/stripe-webhook.test.ts) (wrong secret → `400`, wrong token → `500` then retry succeeds, 5 parallel copies → 1 `confirmed` / 4 `duplicate`) | ✅ |
| Booking status only follows valid transitions | `enforce_booking_transition()` trigger (`SL412`) enforcing 6 states / 7 transitions ([ADR 0005](docs/decisions/0005-webhook-idempotency.md)) | [`04_payments.test.sql`](supabase/tests/database/04_payments.test.sql) (blocks `confirmed → pending` and `completed → cancelled`) | ✅ |
| Unpaid holds release their slot | 35-minute hold, `pg_cron` `expire_holds()`, stale-hold checks in `available_slots()` and `book_slot()` ([ADR 0004](docs/decisions/0004-hold-then-pay.md)) | [`04_payments.test.sql`](supabase/tests/database/04_payments.test.sql) (backdated hold freed by `expire_holds()` and auto-expired on rebook) | ✅ |
| Reminders are sent once | Unique (booking, reminder) row before sending | Running the job twice sends one email | day 4 |

## Stack

- **Next.js 16** (App Router, Server Actions, Cache Components, `proxy.ts`), TypeScript, Tailwind CSS
- **Supabase**: Postgres 17, Row Level Security, Auth, Realtime, pg_cron
- **Tests**: pgTAP for the database, Vitest for TypeScript, Playwright end to end
- **CI**: GitHub Actions starts Supabase in Docker and runs everything on every push

The app holds no service-role key. Every query runs as the signed-in user, so
Postgres policies are the authorisation layer, not application code.

## Run it locally

You need Node 22 and Docker.

```bash
npm install
npx supabase start          # local Postgres, Auth and API in Docker
cp .env.example .env.local  # local Supabase URL and publishable key
npm run dev                 # http://localhost:3000
```

Local Supabase Studio is at http://127.0.0.1:54323.

## Tests

```bash
npm run db:test   # pgTAP: RLS, constraints, SQL functions
npm test          # Vitest unit tests
npm run e2e       # Playwright against a production build + local Supabase
npm run check     # lint + typecheck + unit tests
```

After changing a migration, run `npm run db:reset` then `npm run db:types`.
CI fails if the generated types are out of date.

## Project layout

```
supabase/migrations/       schema, constraints, RLS policies, SQL functions
supabase/tests/database/   pgTAP tests, one file per guarantee
src/app/                   Next.js routes (login, dashboard)
src/lib/supabase/          request-scoped Supabase client + generated types
src/proxy.ts               refreshes the auth session once per navigation
e2e/                       Playwright tests
docs/decisions/            architecture decision records
```

## Roadmap

1. ✅ Accounts, shops, memberships, catalogue, tenant isolation, CI
2. ✅ Availability, bookings with the no-double-booking constraint, public booking page, concurrency test
3. ✅ Stripe test-mode deposits, webhook idempotency, booking state machine, hold expiry
4. Staff calendar, walk-in queue board on Realtime, reminder emails
5. More end-to-end coverage, seeded demo shop, architecture diagram

## Decisions

See [docs/decisions](docs/decisions/README.md).
