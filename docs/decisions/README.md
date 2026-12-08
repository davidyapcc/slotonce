# Architecture decision records

Short notes on why Slotonce is built the way it is. One file per decision,
numbered in the order they were made.

| # | Decision | Status |
|---|---|---|
| [0001](0001-exclusion-constraint.md) | Exclusion constraint for "no double booking" instead of app-level locks | accepted |
| [0002](0002-shared-schema-with-rls.md) | One shared schema, isolated by Row Level Security | accepted |
| [0003](0003-rules-in-sql-functions.md) | Business rules in SQL functions, not the Next.js layer | accepted |
| 0004 | Hold the slot, then take payment | planned (day 3) |
| 0005 | Webhook idempotency and the booking state machine | planned (day 3) |
| 0006 | Server Actions vs route handlers | planned |
