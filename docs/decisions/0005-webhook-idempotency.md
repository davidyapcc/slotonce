# 0005. Webhook idempotency and the booking state machine

- Status: accepted
- Date: 2026-12-24

## Context

Stripe delivers webhook events **at least once** and may retry concurrently or
out of order. A duplicate `checkout.session.completed` event must never double
process a payment or corrupt booking state, and an unauthenticated caller must
not be able to forge a payment confirmation. At the same time, Slotonce keeps
the Next.js app free of a Supabase service-role key
([ADR 0002](0002-shared-schema-with-rls.md)).

## Options

1. **Supabase Edge Function or service-role key in Next.js.** Gives the webhook
   handler privileged access to `bookings` and `stripe_events`, but either
   splits webhook logic into a separate runtime or puts a master bypass key in
   the web app where a bug could defeat RLS across every table.
2. **Database-enforced idempotency, state machine, and a narrow Vault
   capability token.** Keep the app free of a service-role key. Verify Stripe's
   HMAC signature in the webhook route, then call a single `SECURITY DEFINER`
   RPC (`record_payment()`) authenticated by a dedicated token stored in
   Postgres Vault.

## Decision

Option 2.

- **Idempotency in one transaction.** `public.stripe_events` uses the Stripe
  event `id` as its `primary key` (with RLS enabled, no policies, and all
  privileges revoked from `anon` and `authenticated`). Inside `record_payment()`:
  1. Insert `(p_event_id, p_event_type)` with `on conflict (id) do nothing`.
     If no row was inserted, return `'duplicate'`.
  2. Lock the target booking with `select ... for update` so concurrent events
     for the same booking serialize.
  3. Validate the booking status and paid amount (`p_amount_cents >= deposit_cents`),
     transition the booking if appropriate (`'confirmed'`, `'confirmed_late'`,
     `'already_confirmed'`, `'underpaid'`, `'needs_refund'`, or
     `'unknown_booking'`), and update `stripe_events.outcome` and `booking_id`
     before returning.
- **Database-enforced booking state machine.** A `before update of status`
  trigger (`enforce_booking_transition()`) enforces the 6-state, 7-transition
  state machine for every writer (RPCs, direct updates, future jobs):
  - `pending` → `confirmed`, `expired`, `cancelled`
  - `confirmed` → `completed`, `cancelled`, `no_show`
  - `expired` → `confirmed`
  - `cancelled`, `completed`, and `no_show` are terminal.
  Any other transition raises `errcode = 'SL412'`. No-op updates
  (`new.status = old.status`) are allowed.
- **Narrow capability token via Vault.** `PAYMENTS_WEBHOOK_TOKEN` is the single
  exception to the no-privileged-secret rule in the Next.js app. The webhook
  route passes it to `record_payment()`, which compares it against the
  `payments_webhook_token` secret in `vault.decrypted_secrets` and raises
  `42501` on mismatch. Unlike a service-role key, this token grants access to
  exactly one function (`record_payment()`, granted to `anon` only) and cannot
  read or mutate arbitrary tables.
- **HTTP status codes and safe retries.** The route handler returns:
  - `400` for a missing or invalid `stripe-signature` header.
  - `200` for handled outcomes and ignored event types (e.g. non-checkout or
    unpaid events), so Stripe stops retrying.
  - `500` if required env vars are missing or `record_payment()` returns an
    error. Returning `500` is safe to retry because Postgres rolls back the
    entire transaction on error—leaving no row in `stripe_events`—so the next
    Stripe retry can process the event cleanly.

## Consequences

- **Exactly-once booking confirmation.** Concurrent or replayed deliveries of
  the same Stripe event produce one `'confirmed'` and the rest `'duplicate'`;
  a different event ID for an already-confirmed booking returns
  `'already_confirmed'`. Proven by
  [`04_payments.test.sql`](../../supabase/tests/database/04_payments.test.sql)
  and [`stripe-webhook.test.ts`](../../tests/integration/stripe-webhook.test.ts).
- **RLS remains intact.** No service-role key exists in the Next.js app; the
  blast radius of `PAYMENTS_WEBHOOK_TOKEN` is limited to `record_payment()`.
- **Trade-off.** `PAYMENTS_WEBHOOK_TOKEN` must be kept in sync between the app
  environment and the `payments_webhook_token` Vault secret in Postgres.
