# 0005. Webhook idempotency, the booking state machine and the payments token

- Status: accepted
- Date: 2026-12-10

## Context

Stripe delivers webhooks at least once: the same event can arrive twice, out
of order, or concurrently. The app has no service-role key (AGENTS.md), yet the
webhook arrives with no signed-in user and must update a booking that `anon`
cannot see.

## Decision

**Verify, then record once, in one transaction.** The route handler checks the
`Stripe-Signature` header against the raw body, then calls
`record_payment()`. That function inserts the event id into `stripe_events`
with `on conflict do nothing`. A replay inserts nothing and returns
`duplicate`. The first delivery locks the booking row (`for update`) and
confirms it. Concurrent deliveries wait on the primary key and then see the
committed row.

**State machine in a trigger.** `enforce_booking_transition()` allows only
`pending → confirmed | expired | cancelled`, `expired → confirmed` (late
payment), and `confirmed → completed | cancelled | no_show`. Any other change
raises `SL412`, whoever makes it.

**A narrow token, not a service-role key.** `record_payment()` is the only
function `anon` can call that changes payment state, and it requires a token
stored in Supabase Vault (`payments_webhook_token`). The server holds the same
value in `PAYMENTS_WEBHOOK_TOKEN`. A leaked token can only record a payment
for a booking id the attacker already knows, and every call is logged in
`stripe_events`. A leaked service-role key would bypass RLS on every table.

**Status codes drive retries.** 400 for a bad signature, 500 when Postgres
fails (Stripe retries, and the rolled-back event row means the retry is a first
delivery), 200 for everything else, including `duplicate` and `needs_refund`.

## Consequences

- Replays and races are proven harmless: [`04_payments.test.sql`](../../supabase/tests/database/04_payments.test.sql)
  and [`stripe-webhook.test.ts`](../../tests/integration/stripe-webhook.test.ts)
  (5 simultaneous deliveries confirm once).
- `needs_refund`, `underpaid` and `unknown_booking` are logged but not acted on
  automatically. An owner dashboard view is a follow-up.
- The token must be rotated in two places (Vault and the host's env).
