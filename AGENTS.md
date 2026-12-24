<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Architecture invariants

- **Postgres enforces every guarantee**: Implement tenant isolation, data validity, concurrency locks, idempotency, and state transitions in Postgres (RLS, constraints, SQL functions) and **prove** each one with a pgTAP test. Validate in Server Actions with Zod (`src/lib/validation.ts`) for form feedback only.
- **User-scoped queries only**: Query Postgres through `createClient()` (`src/lib/supabase/server.ts`) using the publishable key as the signed-in user. Keep the app free of a service-role key so RLS remains the sole authorization boundary. The single exception is `PAYMENTS_WEBHOOK_TOKEN`, a Vault-checked capability token accepted only by `record_payment()` (see `docs/decisions/0005-webhook-idempotency.md`, ADR 0005).
- **RLS on every `public` table**: Enable RLS and revoke `anon` write privileges on every new table in `public` (`00_helpers.test.sql` fails CI if any `public` table has RLS off).
- **Cache Components & auth**: Because `next.config.ts` enables `cacheComponents`, wrap any Server Component subtree calling `createClient()` in `<Suspense>`. Verify the caller with `supabase.auth.getClaims()` in Server Components and Server Actions; `src/proxy.ts` is optimistic session refresh and redirect only.

## Verification

- **Schema changes**: After editing `supabase/migrations/`, run `npm run db:reset`, `npm run db:types`, and `npm run db:test`. CI fails if `src/lib/supabase/database.types.ts` drifts from the local schema.
- **App & E2E checks**: Run `npm run check` before finishing. `npm run e2e` runs against a production build and requires local Supabase (`npm run db:start`) plus `.env.local` (copied from `.env.example`).

## Docs to consult

- **Tenancy & RLS** (`docs/decisions/0002-shared-schema-with-rls.md`) — read before adding tables, RLS policies, or `SECURITY DEFINER` functions.
- **pgTAP tests** (`supabase/tests/database/01_tenant_isolation.test.sql`) — read before writing database tests for the `pg_temp.act_as()` role-impersonation pattern.
- **Architecture decisions** (`docs/decisions/README.md`) — read before designing booking concurrency, SQL-function business rules, payment holds, webhooks, or Server Action vs route handler boundaries; record accepted decisions there.
- **Guarantees & roadmap** (`README.md`) — read when scoping milestone work or updating the guarantee status table.
