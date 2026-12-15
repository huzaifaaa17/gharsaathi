@AGENTS.md

# GharSaathi – instructions for Claude

Marketplace for domestic help and home healthcare in Pakistan (university project). Roles: `customer`, `house_helper`, `nurse`, `physiotherapist`, `admin`. See README.md for features and setup.

## Non-negotiable rules

- **Supabase PostgreSQL is the only database.** Never add MongoDB, Prisma or another ORM/DB.
- TypeScript everywhere. Reusable components. Business logic lives in `src/features/<feature>/` (queries.ts, actions.ts, schemas.ts), not in page or UI files.
- **Every schema change is a new migration** in `supabase/migrations/` plus pgTAP tests in `supabase/tests/database/`. Never edit an applied migration.
- **RLS on every exposed table.** Authorization is enforced in the database (RLS, security-definer functions that check `auth.uid()` and roles internally) and again on the server. Never trust role values from the browser; the admin role can never be self-assigned.
- **No secret / service-role key in browser code.** Only `NEXT_PUBLIC_SUPABASE_URL` and the publishable key are public. `src/lib/env.ts` rejects secret keys. `src/lib/supabase/admin.ts` is server-only and currently unused.
- **Private data stays private:** CNIC documents, police and professional documents and chat attachments are in private buckets. Never show a full CNIC, an exact home address (only to the provider of a confirmed booking) or private documents to ordinary users. CNIC numbers and documents are blocked in chat.
- **Verification is manual admin review**, never "official NADRA/police verification". Never infer criminal history from a CNIC. Never mark someone police-verified, approve credentials or invent registration numbers automatically. Professional verification is separate from identity and police verification. Healthcare services stay unpublished until the matching credentials are approved. Only approved credentials are displayed.
- Customers must be identity-verified to send booking requests (messaging does not require it). Admins cannot review their own verification. Sensitive admin actions go to `admin_audit_logs`.
- Use dummy data only (fake CNICs `00000-…`, registration numbers `DUMMY-…`). Never use real CNIC documents.
- **Never delete or overwrite data, and never make destructive changes, without the user's explicit approval.** Keep database-driven features; don't replace them with static mock data.
- Explain the schema and security policies before applying migrations.

## Hosted database

- The hosted Supabase project is on the free plan. **Do not apply DDL to it through MCP** (`apply_migration`, DDL via `execute_sql`). Read-only queries, advisors and listings are fine.
- Hosted changes are applied by the user, who pastes SQL files from `supabase/manual/` into the Dashboard SQL Editor. When adding a migration, also create the matching `supabase/manual/hosted-apply-part-N.sql` (migration body plus a `supabase_migrations.schema_migrations` insert) and rehearse it locally first.
- `supabase/manual/new-project/01…12` rebuild an empty project from scratch (13 creates the first admin). Keep that folder in sync when adding migrations.
- Never handle the user's secrets (DB password, SMTP/API keys, access tokens), and never ask the user to paste them.

## Next.js 16 notes (this is not the Next.js in your training data)

- Read `node_modules/next/dist/docs/` before writing Next code.
- `cacheComponents` is on: request-time data (cookies, auth, searchParams) must render inside `<Suspense>`. Use `"use cache"` + `cacheTag` for shared data, and `updateTag` (Server Actions only) to invalidate it.
- `src/proxy.ts` (not middleware) refreshes the session, handles `/[lang]` and protects routes. Protected prefixes are in `src/lib/supabase/proxy.ts`.
- `error.tsx` receives `retry`. After adding routes, run `npx next typegen` so `PageProps<"/[lang]/...">` types exist.
- A Server Action called from a component that may unmount on navigation can fail with "Server Action not found". For fire-and-forget calls, use a client RPC instead.

## Supabase notes

- Clients are in `src/lib/supabase/` (`server.ts`, `client.ts`, `public.ts`, `proxy.ts`). Auth checks are in `src/lib/auth/`. `getClaims()` verifies JWTs locally.
- PostgREST builders are lazy: always `await` them or call `.then()`, or the request never runs.
- Database errors with custom codes (GS001…GS005) are turned into readable messages in `src/lib/action-result.ts`.
- Regenerate types with `npm run db:types` after migration changes.
- The email OTP is 8 digits (`EMAIL_OTP_LENGTH`), and it must match the hosted Auth setting.

## Commands

```bash
npm run lint && npm run typecheck
npm test                      # Vitest. Use this, NOT `npx vitest` (lower-case Windows drive letter bug)
npm run test:db:clean         # pgTAP on an unseeded local DB; run `npx supabase db reset --local` afterwards
npm run test:db:race          # double-booking race test
npm run build
# E2E against a seeded local DB (production build is much faster than dev):
npx supabase db reset --local
E2E_SEED_USERS=1 PW_CHANNEL=chrome npx playwright test --workers=1
```

For a production server on port 3100 against local Supabase, set `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, the local publishable key and `NEXT_PUBLIC_SITE_URL=http://localhost:3100`. Then run `npx next build && npx next start -p 3100`, and pass `E2E_BASE_URL=http://localhost:3100` to Playwright.

Seed accounts (local only): `customer@`, `helper@`, `nurse@`, `physio@`, `admin@gharsaathi.test`, password `GharSaathi-dev-2026!`. `admin.spec.ts` unlists the physio, so later specs use the nurse.

## CI and Docker

- `.github/workflows/ci.yml` runs checks, gitleaks, pgTAP plus the race test, and e2e on a local Supabase in the runner. No GitHub secrets are needed.
- `.github/workflows/docker.yml` builds, smoke-tests and scans the image with Trivy. It publishes to ghcr.io only when the repository variables `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `DOCKER_SITE_URL` are set.
- `next build` prerenders using data from Supabase, so a Docker build needs a reachable database. Build locally with `docker build --network=host` (host networking) against local Supabase.
- `output: "standalone"` is enabled only when `NEXT_OUTPUT=standalone` (set in the Dockerfile).
- In route handlers on a self-hosted server, `request.nextUrl.origin` is the bind address (`0.0.0.0:3000`). Use relative redirects.

## Working style

- Proceed step by step. Run lint, typecheck, unit, pgTAP and relevant e2e tests before saying work is done, and report failures honestly.
- Only stop processes you started.
- Never commit `.env*` files or anything containing secrets or personal emails.
