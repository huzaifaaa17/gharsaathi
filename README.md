# GharSaathi – Pakistan

## Architecture

```mermaid
flowchart TB
  subgraph USERS["👥 Who uses GharSaathi"]
    direction LR
    CU["🏠 Customer<br/>search · book · chat · review"]
    PR["🧹 House helper · 🩺 Nurse · 💪 Physiotherapist<br/>services · availability · jobs"]
    AD["🛡️ Admin<br/>verifications · reports · audit"]
  end

  subgraph APP["⚡ Next.js 16 app · TypeScript · English / Urdu"]
    direction TB
    PX["🚦 proxy.ts<br/>session refresh · /en · /ur · route guard by role"]
    subgraph SRV["🖥️ Server"]
      direction LR
      RSC["Server Components<br/>dashboards per role"]
      SA["Server Actions<br/>Zod validation · auth check"]
      FEAT["src/features/*<br/>queries · actions · schemas"]
    end
    subgraph BRW["🌐 Browser"]
      direction LR
      UI["React UI<br/>shadcn · Tailwind"]
      RT["💬 Live chat · 🔔 bell<br/>Realtime subscriptions"]
      UP["📎 Document uploads"]
    end
  end

  subgraph SB["🟢 Supabase · PostgreSQL is the only database"]
    direction TB
    AUTH["🔐 Auth<br/>password · 8-digit email code · JWT"]
    API["🔌 PostgREST API<br/>publishable key + user's JWT"]
    subgraph PG["🐘 PostgreSQL"]
      direction LR
      RLS["🛡️ Row-Level Security<br/>on every table"]
      RPC["⚙️ Secure functions<br/>booking · verification · admin"]
      TRG["🔁 Triggers<br/>notifications · block guards · audit log"]
      CRON["⏰ pg_cron<br/>expire bookings · 24 h reminders"]
      DATA[("🗄️ Tables<br/>profiles · bookings · messages<br/>reviews · reports · audit logs")]
    end
    STO["🔒 Storage<br/>private: CNIC · credentials · police · chat<br/>public: avatars only"]
    REAL["📡 Realtime<br/>messages · notifications · calendars"]
  end

  MAIL["✉️ SMTP email<br/>sign-up · codes · password reset"]

  USERS ==>|HTTPS| PX
  PX --> RSC
  UI -->|forms| SA
  RSC --> FEAT
  SA --> FEAT
  FEAT -->|"queries + RPC calls"| API
  PX -->|"refresh session"| AUTH
  API --> RLS
  RLS --> DATA
  API --> RPC
  RPC --> DATA
  TRG --> DATA
  CRON --> RPC
  UP -->|"owner-only upload"| STO
  RT <-->|websocket| REAL
  DATA -.->|"row changes"| REAL
  AUTH --> MAIL

  classDef user fill:#ecfeff,stroke:#0e7490,stroke-width:2px,color:#083344
  classDef app fill:#f1f5f9,stroke:#334155,color:#0f172a
  classDef supa fill:#ecfdf5,stroke:#059669,color:#064e3b
  classDef guard fill:#fef2f2,stroke:#dc2626,stroke-width:2px,color:#7f1d1d
  classDef ext fill:#fffbeb,stroke:#d97706,color:#78350f
  class CU,PR,AD user
  class RSC,SA,FEAT,UI,RT,UP app
  class API,RPC,TRG,CRON,DATA,REAL supa
  class PX,RLS,AUTH,STO guard
  class MAIL ext
```

**Red boxes are security checkpoints.** Every request passes through several of them:

| Layer | What it checks |
| --- | --- |
| 🚦 `proxy.ts` | Signed in? Allowed to open this page for this role? |
| 🖥️ Server Actions | Input is valid (Zod) and the user may perform the action |
| 🛡️ Row-Level Security and secure functions | The database itself decides which rows a user may read or change. This still holds if someone calls the API directly |
| 🔒 Private Storage | CNIC, credential, police and chat files open only for their owner, chat participants or admins |

---

A marketplace that connects households in Pakistan with **house helpers**, **nurses** and **physiotherapists**. Customers can search for verified providers, book them for a visit, a package or permanent / live-in work, chat with them, and leave reviews. Admins review identity documents and professional credentials before anyone appears publicly.

University semester project. Built with Next.js and Supabase (PostgreSQL).

> **Important:** identity and document checks in this app are a *manual review* by platform admins. They are **not** official NADRA or police verification, and the app never infers anything about a person from their CNIC.

---

## Features

### Accounts and roles
- Sign up / sign in with email and password, 8-digit email codes, and password reset.
- Five roles: `customer`, `house_helper`, `nurse`, `physiotherapist`, `admin`.
- The admin role can never be chosen at sign-up. The database ignores role values sent from the browser.
- English and Urdu interface (`/en/...`, `/ur/...`).

### Verification
- **Identity (CNIC):** front/back images and a selfie are uploaded to a private bucket and reviewed by an admin. Customers must be verified before they can send booking requests. Providers must be verified before they are listed.
- **Professional credentials:** nurses and physiotherapists upload qualifications and registrations. Healthcare services stay unpublished until an admin approves the matching credential. Only approved credentials are ever shown.
- **Police verification:** a separate workflow (requested → pending → submitted → completed / rejected). Customers only see a yes/no badge, never the documents.
- Every admin decision is written to an audit log.

### Marketplace and bookings
- Search by service type, city, town, price, rating and availability.
- Provider profiles with services, weekly availability, badges and reviews.
- Bookings for single visits and packages, with protection against double-booking the same time slot (enforced in PostgreSQL).
- Permanent and live-in job posts that providers can apply to.
- Unanswered bookings expire automatically. Confirmed bookings get a reminder 24 hours before they start (pg_cron).

### Messaging and notifications
- Real-time chat (Supabase Realtime) between a customer and a provider. Only the two participants can read or send messages.
- Image/PDF attachments, read receipts and unread badges. CNIC numbers and CNIC documents are blocked from chat.
- Notification centre with a live bell, a filter by type and mark-as-read.

### Safety
- Block a user: they can no longer message, book or apply to you, and they disappear from your search results.
- Report a user, booking, message or review to the admins.
- Safety guidelines page with Pakistani emergency numbers (Police 15, Rescue 1122, Edhi 115 and others).

### Reviews
- Customers review completed bookings. Providers can post a public reply, and edit or remove it later.
- Admins can hide and restore reviews. Hidden reviews disappear from public pages.

### Admin dashboard
- Users, identity verifications, credentials, police checks, services, listings, bookings, reports, reviews and the audit log.
- Admins cannot approve their own verification. Every view of a private document is logged.

---

## Security and privacy

- **Supabase PostgreSQL is the only database.** All business rules are enforced in the database (row-level security, constraints, triggers, security-definer functions) and checked again on the server.
- **Row-level security is enabled on every table.** Users can only see their own private data; admins are checked in the database, not in the browser.
- **Private storage:** `identity-documents`, `professional-documents`, `police-documents` and `chat-attachments` are private buckets, readable only by the owner, chat participants or admins. Only `avatars` is public.
- **No secret keys in the browser.** The app uses the Supabase *publishable* key and refuses to start if a secret or service-role key is put in a public variable.
- **Addresses are protected.** A customer's exact home address is shown only to the provider of a confirmed booking. Search shows city and town only.
- **CNICs are masked.** Full CNIC numbers and images are never shown to ordinary users.
- **Development uses dummy data only.** The seed contains fictional people with obviously fake CNIC numbers (`00000-…`) and registration numbers (`DUMMY-…`).

---

## Tech stack

| Area | Tools |
| --- | --- |
| Framework | Next.js 16 (App Router, Server Components, Server Actions, Cache Components), React 19, TypeScript |
| UI | Tailwind CSS v4, shadcn/ui on Base UI, lucide-react icons, sonner toasts |
| Forms and validation | react-hook-form, Zod 4 |
| Backend | Supabase: PostgreSQL, Auth, Storage, Realtime, pg_cron |
| Tests | Vitest + Testing Library (unit), pgTAP (database), Playwright (end-to-end, mobile and desktop) |

---

## Project structure

```
src/
  app/[lang]/          Pages (routes), per language
    (auth)/            login, signup, verify-otp, forgot-password
    find/, providers/  Public marketplace and provider profiles
    customer/          Customer dashboard (bookings, jobs, favourites, reviews)
    provider/          Provider dashboard (services, availability, bookings, jobs, reviews)
    account/           Identity, credentials, police verification, safety
    messages/          Chat
    notifications/     Notification centre
    admin/             Admin dashboard
  features/<feature>/  Business logic per feature: queries.ts, actions.ts, schemas.ts, components/
  components/          Shared components (shared/) and UI primitives (ui/)
  lib/                 Supabase clients, auth helpers, env checks, i18n, time utilities
  types/database.ts    Types generated from the database schema
  proxy.ts             Request proxy: session refresh, language and route protection
supabase/
  migrations/          Database schema, in order (the source of truth)
  tests/database/      pgTAP tests, one file per migration area
  tests/concurrency/   Double-booking race test
  templates/           Auth email templates
  seed.sql             Local-only fictional test data
  manual/              SQL files for applying migrations through the Dashboard SQL Editor
e2e/                   Playwright tests
```

---

## Getting started

### Requirements
- Node.js 20.9 or newer
- Docker Desktop (for the local Supabase stack)
- A Supabase project (the free plan is enough) if you want to use a hosted database

### 1. Install

```bash
npm install
```

### 2. Environment variables

Copy `.env.example` to `.env.local` and fill it in:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
NEXT_PUBLIC_SITE_URL=http://localhost:3000
NEXT_PUBLIC_PHONE_AUTH_ENABLED=false
```

Use the **publishable** key only. Never put the secret / service-role key, the database password or SMTP keys in any file in this repository. `.env*` files are git-ignored.

### 3a. Local database (recommended for development)

```bash
npx supabase start -x studio,edge-runtime,vector,logflare
npx supabase db reset --local      # applies all migrations and supabase/seed.sql
```

Create `.env.development.local` (git-ignored; it overrides `.env.local` for `next dev` only):

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY from `npx supabase status`>
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

Local test accounts (fictional, local only), password `GharSaathi-dev-2026!`:
`customer@gharsaathi.test`, `helper@gharsaathi.test`, `nurse@gharsaathi.test`, `physio@gharsaathi.test`, `admin@gharsaathi.test`.
Email codes arrive in Mailpit at http://127.0.0.1:54324.

### 3b. Hosted Supabase project

For a new, empty project, open **Dashboard → SQL Editor** and run the files in `supabase/manual/new-project/` in number order (`01` to `09`). They create the full schema, storage buckets, scheduled jobs and the city list. No people or test accounts are created.

Then set these in **Authentication**:
- **URL configuration:** Site URL `http://localhost:3000` (or your deployed URL), plus redirect URL `<site>/auth/confirm`.
- **Email:** confirm email on, OTP length **8**, minimum password length 8, requirements "lowercase, uppercase letters and digits".
- **Email templates:** use the HTML in `supabase/templates/`.
- **SMTP:** your own email provider.

To create the first admin, sign up normally, then edit and run `supabase/manual/new-project/10-make-admin-AFTER-SIGNUP.sql` with that account's email.

### 4. Run

```bash
npm run dev                  # development server on http://localhost:3000
npm run build && npm start   # production build (much faster)
```

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / serve it |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generates route types and runs `tsc` |
| `npm test` | Unit tests (Vitest) |
| `npm run test:db:clean` | Resets the local DB without seed data and runs all pgTAP tests |
| `npm run test:db:race` | Parallel sessions trying to double-book the same slot |
| `npm run test:e2e` | Playwright tests (add `PW_CHANNEL=chrome` to use installed Chrome) |
| `npm run db:reset` | Re-applies migrations and the seed to the local DB |
| `npm run db:types` | Regenerates `src/types/database.ts` from the local DB |

### End-to-end tests

Most browser tests sign in as the seed accounts, so run them against the **local seeded database**:

```bash
npx supabase db reset --local
E2E_SEED_USERS=1 npx playwright test --workers=1
```

| Spec | Covers |
| --- | --- |
| `smoke.spec.ts` | Public pages, sign-in and sign-up forms |
| `dashboards.spec.ts` | Every dashboard page for every role |
| `messaging.spec.ts` | Live chat between two users, read receipts, attachments, CNIC guards, outsider access |
| `admin.spec.ts` | Admin-only access, listing block/unblock, audit entries, logged document views |
| `safety.spec.ts` | Emergency numbers, blocking, reports reaching admins live, notification centre |
| `access.spec.ts` | Route protection by role, and direct API attempts to read private data or gain admin rights |

Set `E2E_BASE_URL=http://localhost:3100` to test a production build (`next build && next start -p 3100`). `test:db:clean` wipes local data, so run `npx supabase db reset --local` afterwards.

---

## Disclaimer

This is a student project. Document checks are manual reviews by the platform's admins and are not official NADRA, police or professional-council verification. Do not upload real CNIC documents to a development environment.
