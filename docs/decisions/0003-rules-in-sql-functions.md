# 0003. Business rules in SQL functions, not the Next.js layer

- Status: accepted
- Date: 2026-12-08

## Context

Booking a slot involves several coupled rules: the shop and active service
must exist, the start time must be in the future and fit within a single local
opening-hours window, "any barber" (`p_staff_id is null`) must try active staff
in order until one succeeds, and deposit services must start as `pending` with a
hold (originally 10 minutes; updated to 35 minutes in [ADR 0004](0004-hold-then-pay.md))
while free services start `confirmed`. We had to decide whether
this logic lives in Next.js Server Actions or in Postgres.

## Options

1. **Next.js Server Action.** Orchestrate reads, time-zone math, and inserts in
   TypeScript, using Zod for validation and Supabase queries for writes. Easy to
   write in TypeScript, but splits multi-step checks across network round-trips,
   requires granting `INSERT` on `bookings` to `anon`/`authenticated`, and
   leaves any other client (or direct RPC call) able to skip rules.
2. **Postgres SQL function (`book_slot()`).** Keep the rules inside a
   `SECURITY DEFINER` function in Postgres (`set search_path = ''`), and revoke
   direct `INSERT`/`DELETE`/`TRUNCATE` on `bookings` from `anon` and
   `authenticated`.

## Decision

Option 2. `book_slot()` (and `available_slots()`) live in Postgres; the Server
Action in [`src/app/s/[slug]/actions.ts`](../../src/app/s/[slug]/actions.ts)
only runs Zod for form-field feedback, calls `supabase.rpc("book_slot", ...)`,
and maps SQL error codes (`SL409`, `SL410`, `SL422`, `P0002`) to user messages.

## Consequences

- **One source of truth.** Time-zone conversion, opening-hours checks, hold
  calculation, and barber assignment live in one place.
- **Atomic.** Every check and the `INSERT` (including the `exclusion_violation`
  fallback loop across active staff) execute in a single transaction.
- **Callable by any client.** The Next.js app, integration tests, and any
  future mobile or webhook client share the exact same contract without
  duplicating logic or exposing direct table inserts.
- **Testable with pgTAP.** [`03_no_double_booking.test.sql`](../../supabase/tests/database/03_no_double_booking.test.sql)
  exercises past times, closing-time boundaries, cross-shop barber spoofing,
  "any barber" fallback, and revoked direct inserts without spinning up Next.js.
- **Trade-off.** PL/pgSQL is less ergonomic for per-field UI validation, so Zod
  remains in the Server Action for form feedback while Postgres stays the
  authoritative boundary.
