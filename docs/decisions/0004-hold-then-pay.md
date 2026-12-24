# 0004. Hold the slot, then take payment

- Status: accepted
- Date: 2026-12-24

## Context

Services with a deposit (`deposit_cents > 0`) require a Stripe Checkout payment
before a booking is `confirmed`. Because payment happens outside our database
on a hosted Checkout page, two customers can try to book the same slot while
one is still entering card details, and a customer may abandon Checkout without
paying. We had to decide whether to charge before claiming the slot or claim a
time-limited hold first.

## Options

1. **Pay first, book after.** Send the customer to Stripe Checkout without
   inserting a `bookings` row, then insert a `confirmed` row when the webhook
   arrives. Avoids hold rows and expiry jobs, but lets two customers pay for the
   same slot simultaneously; the loser has to be refunded automatically or
   manually, creating a bad customer experience and refund fees.
2. **Hold first, then pay.** Insert a `pending` row in `bookings` (which the
   [ADR 0001](0001-exclusion-constraint.md) exclusion constraint already treats
   as blocking) with a `hold_expires_at` timestamp before creating the Stripe
   Checkout Session, then let the webhook flip `pending` to `confirmed` and
   expire unpaid holds.

## Decision

Option 2.

- **Hold duration vs Checkout expiry.** `book_slot()` sets `hold_expires_at` to
  `now() + interval '35 minutes'` for deposit services (updated from the
  initial 10-minute hold in [ADR 0003](0003-rules-in-sql-functions.md)).
  Stripe Checkout requires `expires_at` to be at least 30 minutes in the
  future, so the Checkout Session is created with `expires_at` set to 31
  minutes from now. The 4-minute buffer keeps the DB hold alive until after
  Stripe closes the Checkout page.
- **Background expiry plus stale-hold handling.** A `pg_cron` job
  (`expire-booking-holds`) runs `expire_holds()` every minute (`* * * * *`) to
  flip overdue `pending` rows (`hold_expires_at <= now()`) to `expired`.
  Because a cron tick can lag by up to a minute, both `available_slots()` and
  `book_slot()` also treat overdue holds as stale:
  - `available_slots()` only treats a booking as blocking when
    `status = 'confirmed'` or `status = 'pending' and hold_expires_at > now()`.
  - `book_slot()` expires any overlapping stale `pending` row for that barber
    immediately before attempting the `INSERT`, so the exclusion constraint
    never blocks a new customer waiting on a cron run.
- **Late payments.** If a webhook arrives after a hold has already expired,
  `record_payment()` handles both cases inside the same transaction:
  - If the slot is still free, transitioning `expired -> confirmed` succeeds
    and returns `'confirmed_late'`.
  - If another booking took the slot (triggering `exclusion_violation`), or if
    the booking is already `cancelled`, `completed`, or `no_show`, it returns
    `'needs_refund'` so the event is recorded and logged for refund.

## Consequences

- **No double-charged slots during normal Checkout.** Only one customer can
  reach Stripe Checkout for a given barber and time range.
- **No unpayable holds.** The Server Action checks that Stripe is configured
  (`getStripe()`) before calling `book_slot()`, so a misconfigured deployment
  never locks a slot.
- **Self-healing expiry.** Even if `pg_cron` is paused or behind, stale holds
  never hide available slots or block new bookings. Proven by
  [`04_payments.test.sql`](../../supabase/tests/database/04_payments.test.sql).
- **Trade-off.** Abandoned Checkouts hold a slot for up to 35 minutes (driven
  by Stripe's 30-minute minimum). Refunds for rare `needs_refund` outcomes are
  surfaced via logs and `stripe_events.outcome` rather than auto-refunded.
