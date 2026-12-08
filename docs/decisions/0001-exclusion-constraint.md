# 0001. Exclusion constraint for "no double booking" instead of app-level locks

- Status: accepted
- Date: 2026-12-08

## Context

Two customers can click "Book" for the same barber and time slot at the same
millisecond. Slotonce must guarantee that at most one active booking (`pending`
or `confirmed`) occupies any overlapping time range for a given staff member,
even under concurrent requests or multiple app instances.

## Options

1. **Application-level locks (in-memory mutex or Redis lock).** Only protects
   code paths that acquire the same lock. Doesn't cover direct SQL/RPC calls,
   background jobs, or multiple app instances unless every writer coordinates
   through the lock service, and still requires handling lock expiry and
   failures.
2. **`SELECT ... FOR UPDATE`.** Locks existing rows, not gaps. When a slot is
   empty, two concurrent transactions both see zero rows, neither blocks the
   other, and both insert overlapping bookings. Fixing that requires locking a
   parent row (such as the `staff` row), which serializes all bookings for that
   barber across every date.
3. **`SERIALIZABLE` transactions.** Correct in theory, but Postgres detects
   conflicts by aborting transactions with `40001` (`serialization_failure`),
   forcing every caller to implement retry loops and risking false-positive
   aborts on unrelated contention.
4. **Postgres exclusion constraint (`EXCLUDE USING gist`).** Declares on
   `bookings` that no two rows with `status in ('pending', 'confirmed')` may
   have the same `staff_id` and overlapping `during` (`tstzrange`).

## Decision

Option 4. `bookings` defines a generated `tstzrange` column `during` (`[)`) and
the constraint:

```sql
constraint bookings_no_double_booking exclude using gist (
  staff_id with =,
  during   with &&
) where (status in ('pending', 'confirmed'))
```

`book_slot()` never does a check-then-insert: it attempts the `INSERT` and
catches `exclusion_violation` (trying the next active barber when `p_staff_id`
is `null`, or raising `SL409`).

## Consequences

- **Declarative and universal.** Postgres enforces the invariant for every
  client, migration, and background job—no application bug can bypass it.
- **Correct under any concurrency.** Back-to-back bookings (`[10:00, 10:30)` and
  `[10:30, 11:00)`) succeed, cancelled/expired rows release their slot, and
  overlapping inserts fail deterministically. Proven by
  [`03_no_double_booking.test.sql`](../../supabase/tests/database/03_no_double_booking.test.sql)
  and [`concurrent-booking.test.ts`](../../tests/integration/concurrent-booking.test.ts)
  (50 parallel requests → 1 success, 49 `SL409`s; without the constraint, all 50
  succeed).
- **Cost.** Requires the `btree_gist` extension (to index `uuid` equality
  alongside `tstzrange` overlap in one GiST index) and ties the guarantee to
  Postgres.
