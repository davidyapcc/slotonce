# 0004. Hold the slot, then take payment

- Status: accepted
- Date: 2026-12-10

## Context

Services with a deposit must be paid before the booking counts. Payment happens
on Stripe Checkout, off our site, and can take minutes or never finish. Two
customers must not pay for the same slot, and an abandoned checkout must not
block a slot forever.

## Options

1. **Pay first, book after.** Create the booking only when the webhook arrives.
   No abandoned holds, but two customers can pay for the same slot and one of
   them needs a refund every time it happens.
2. **Hold first, pay after.** `book_slot()` inserts a `pending` booking with
   `hold_expires_at`. The exclusion constraint blocks the slot for everyone
   else while the customer pays. The webhook moves it to `confirmed`; pg_cron
   moves unpaid holds to `expired`.

## Decision

Option 2. The hold lasts 35 minutes and the Checkout Session expires after 31,
because Stripe requires at least 30. The hold always outlives the checkout page,
so a customer who pays in time can't lose the slot.

Expired holds stop blocking in two places, so the 1-minute cron delay never
matters: `available_slots()` ignores pending holds past `hold_expires_at`, and
`book_slot()` expires stale overlapping holds before its insert.

## Consequences

- Double payment for one slot can't happen while a hold is live.
- A payment can still arrive after expiry (Stripe retries for days). If the
  slot is still free the booking confirms late (`confirmed_late`); if someone
  else took it, the event is stored as `needs_refund` for a human.
- A cancelled checkout keeps the slot blocked until the hold expires. Releasing
  it early is a follow-up (`release_hold()`).
