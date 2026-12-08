# Architecture decision records

Short notes on why Slotonce is built the way it is. One file per decision,
numbered in the order they were made.

| # | Decision | Status |
|---|---|---|
| [0001](0001-exclusion-constraint.md) | Exclusion constraint for "no double booking" instead of app-level locks | accepted |
| [0002](0002-shared-schema-with-rls.md) | One shared schema, isolated by Row Level Security | accepted |
| [0003](0003-rules-in-sql-functions.md) | Business rules in SQL functions, not the Next.js layer | accepted |
| [0004](0004-hold-then-pay.md) | Hold the slot, then take payment | accepted |
| [0005](0005-webhook-idempotency.md) | Webhook idempotency, the booking state machine and the payments token | accepted |
| 0006 | Server Actions vs route handlers | planned |
