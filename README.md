# Prowider — Book My Packers Assessment

Prowider is a lead-distribution and provider-operations platform built for the Book My Packers
assessment. Customers submit one moving/service enquiry; the backend validates it, prevents
duplicates, selects exactly three eligible providers according to service-specific rules and
monthly quotas, records the allocation atomically, and pushes live updates to the operations
dashboard.

The application is complete and verified locally. It has **not been publicly deployed** because no
git remote or hosting credentials were available in the workspace. See
[Deployment Status](#deployment-status).

---

## Table of Contents

- [Highlights](#highlights)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Repository Structure](#repository-structure)
- [Quick Start](#quick-start)
- [Roles and Accounts](#roles-and-accounts)
- [Lead Distribution Rules](#lead-distribution-rules)
- [Concurrency and Recovery](#concurrency-and-recovery)
- [Payments, Webhooks and Security](#payments-webhooks-and-security)
- [Real-Time Updates](#real-time-updates)
- [API Summary](#api-summary)
- [Screenshots](#screenshots)
- [Testing and Verification](#testing-and-verification)
- [Documentation](#documentation)
- [Deployment Status](#deployment-status)
- [Known Limitations](#known-limitations)

---

## Highlights

- **Customer enquiry portal** with React Hook Form + Zod validation, duplicate prevention per
  mobile number + service, and instant distribution to three providers.
- **Service-specific distribution**: mandatory providers plus rotating pool providers for Service
  1, Service 2, and Service 3; inactive providers and exhausted quotas are skipped.
- **Strict monthly quota control** (`10` leads per provider per UTC month) backed by row locks,
  conditional updates, PostgreSQL `CHECK` constraints, and a global allocation advisory lock.
- **All-or-nothing allocation with recovery**: if three providers cannot be found, the lead stays
  `PENDING`, a `pending_allocations` row is saved, and an administrator can retry later.
- **Verified payment webhooks**: HMAC-SHA256 signature verification over the raw body before
  payload parsing, idempotent event processing, immediate `401` rejection, audit logging, and
  quota reset to `0/10` only after a valid success webhook.
- **Operations dashboard** with KPIs, charts, provider cards/details, per-provider sections showing
  quota, received and remaining counts, and received-lead lists with search, service filtering, and
  pagination, plus lead management, pending allocation recovery, notification retries, and
  subscription/payment history.
- **Live dashboard updates**: authenticated SSE refreshes provider sections, lead counts, remaining
  quotas, and charts automatically when an enquiry is submitted in another browser tab, with no page
  reload.
- **Assessment Testing Panel** for one-click concurrency, webhook, quota, and recovery simulations.
- **Authenticated SSE** with replay buffer, heartbeats, reconnect backoff, and refresh-on-connect.
- **Professional light-only UI** with responsive layout and no dark-mode surfaces.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js `15.1.3` App Router, React `19`, TypeScript, Tailwind CSS, Recharts, React Hook Form, Zod |
| Backend | Next.js `15.1.3` route handlers (port `4000`), TypeScript, Zod, Prisma |
| Database | PostgreSQL (local PostgreSQL 18 for development/tests; hosted Supabase via IPv4 session pooler) |
| Auth | Signed HttpOnly session cookie (HMAC-SHA256, 24-hour expiry), bcrypt password hashes, DB role check per request |
| Real-time | Server-Sent Events (in-process client registry + bounded replay buffer) |
| Testing | Node.js test runner via `tsx`, disposable `prowider_test` database, 11 integration tests |

## Architecture

```text
Customer / Admin Browser
        │
        ▼
Next.js Frontend (port 3000)
  ├── Pages: /, /login, /request-service, /dashboard, /providers/[id], /test-tools
  └── /api/* rewrite ──► Next.js Backend (port 4000)
                              ├── Auth / RBAC / Zod validation
                              ├── Dashboard, Leads, Providers, Notifications APIs
                              ├── Distribution Engine (advisory lock + quota row locks)
                              ├── Payment Webhook (HMAC verification + idempotency)
                              ├── SSE Stream (/api/events)
                              └── Prisma ──► PostgreSQL
```

- Runtime database connection uses `DATABASE_URL`; migrations use `DIRECT_URL`.
- Hosted Supabase is accessed through the IPv4 session pooler on `5432`
  (`connection_limit=5&pool_timeout=30&sslmode=require`).
- `database/prisma/` is the canonical schema/migration/seed source. `backend/scripts/sync-database.mjs`
  copies it into `backend/prisma/` before every Prisma, build, seed, and test command. Never edit
  `backend/prisma/` directly.

## Repository Structure

```text
assign 1n/
├── backend/                     # API service on port 4000
│   ├── app/api/                 # Route handlers (auth, leads, dashboard, allocations, webhooks, test)
│   ├── lib/                     # Auth, Prisma client, validation, domain services, API helpers
│   ├── prisma/                  # Generated mirror — do not edit
│   ├── scripts/sync-database.mjs
│   ├── tests/integration.test.ts
│   ├── .env.example
│   └── .env.test.example
├── frontend/                    # Next.js UI on port 3000
│   ├── app/                     # Pages and global styles
│   ├── components/              # Layout, forms, tables, charts, subscriptions, UI primitives
│   ├── hooks/                   # Auth, dashboard, leads, SSE
│   ├── lib/                     # API client, validation, constants, formatting
│   └── .env.example
├── database/                    # Canonical Prisma schema, migrations, seed, env example
├── docs/                        # Complete project documentation (16 files)
├── screenshots/                 # Seven verified UI screenshots
├── .env.example                 # Consolidated environment variable reference
├── .gitignore
├── package.json                 # Root convenience scripts
└── README.md
```

## Quick Start

### Prerequisites

- Node.js `>= 20` (verified with `v22.23.1`) and npm `>= 10` (verified with `10.9.8`)
- PostgreSQL `15+` locally, or a Supabase PostgreSQL project
- Optional: `psql`, `pg_dump`, `pg_restore`

### 1. Install dependencies

```bash
npm run setup
# equivalent to: npm --prefix backend install && npm --prefix frontend install
```

### 2. Configure environment files

Copy the examples and fill in real values. Root `.env.example` lists every variable for reference.

**Backend** — copy `backend/.env.example` to `backend/.env`:

```env
DATABASE_URL="postgresql://postgres.<project-ref>:<password>@aws-1-eu-west-1.pooler.supabase.com:5432/postgres?connection_limit=5&pool_timeout=30&sslmode=require"
DIRECT_URL="postgresql://postgres.<project-ref>:<password>@aws-1-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require"
AUTH_SECRET="replace-with-at-least-16-random-characters"
ADMIN_EMAIL="admin@prowider.io"
ADMIN_PASSWORD="choose-a-strong-admin-password"
PROVIDER_EMAIL="provider@prowider.io"
PROVIDER_PASSWORD="choose-a-strong-provider-password"
PAYMENT_WEBHOOK_SECRET="replace-with-at-least-16-random-characters"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

For local PostgreSQL, use:

```env
DATABASE_URL="postgresql://prowider:YOUR_PASSWORD@127.0.0.1:5432/prowider?schema=public"
DIRECT_URL="postgresql://prowider:YOUR_PASSWORD@127.0.0.1:5432/prowider?schema=public"
```

**Frontend** — copy `frontend/.env.example` to `frontend/.env.local`:

```env
BACKEND_URL="http://127.0.0.1:4000"
NEXT_PUBLIC_API_BASE_URL=""
```

**Test environment** — copy `backend/.env.test.example` to `backend/.env.test` and point it at a
disposable database such as `prowider_test`. `npm test` **resets** this database on every run.

### 3. Prepare the database

```bash
npm --prefix backend run prisma:deploy   # sync + prisma migrate deploy
npm --prefix backend run prisma:seed     # sync + seed admin, provider viewer, services, providers, quotas
```

> Back up any hosted database before migrating. Never run `prisma migrate reset` against shared or
> hosted data.

### 4. Run

Development:

```bash
npm run dev:backend    # http://localhost:4000
npm run dev:frontend   # http://localhost:3000
```

Production-style (build first, stop dev servers before building):

```bash
npm run build
npm run start:backend
npm run start:frontend
```

Open `http://localhost:3000`.

> Building while a dev server is running overwrites `.next` with development artifacts. Stop dev
> servers, rebuild, then run `next start`.

## Roles and Accounts

Seeded accounts are configured through environment variables; passwords are never stored in the
repository or documentation.

| Role | Seeded email variable | Capabilities |
| --- | --- | --- |
| Administrator (`ADMIN`) | `ADMIN_EMAIL` (example: `admin@prowider.io`) | Full read access; provider activation, pending-allocation retry, notification retry, subscription initiation, webhook/concurrency test tools |
| Provider viewer (`PROVIDER`) | `PROVIDER_EMAIL` (example: `provider@prowider.io`) | View dashboard, leads, providers, quotas, notifications, SSE stream; initiate pending subscription requests (webhook-only activation; no access to admin test tools or retries) |
| Public customer | No account | Submit an enquiry via `/request-service` (`POST /api/leads`) and view services |

Session cookies are `HttpOnly`, `SameSite=Lax`, signed with `AUTH_SECRET`, valid for 24 hours, and
revalidated against the database on each authenticated request (deactivated users are rejected).

## Lead Distribution Rules

Every allocated lead gets **exactly three distinct, active, eligible providers** with available
monthly quota. If all three cannot be assigned, no assignment or quota increment is committed.

| Service | Mandatory providers | Pool providers |
| --- | --- | --- |
| Service 1 | `PROV-001` | Rotating selection of 2 from `PROV-002`, `PROV-003`, `PROV-004` |
| Service 2 | `PROV-005` | Rotating selection of 2 from `PROV-006`, `PROV-007`, `PROV-008` |
| Service 3 | `PROV-001`, `PROV-004` | Rotating selection of 1 from all remaining eligible providers (`PROV-002`, `PROV-003`, `PROV-005`, `PROV-006`, `PROV-007`, `PROV-008`) |

- Quota: `10` leads per provider per UTC calendar month; tracked in `provider_quotas`.
- Pool rotation cursors are persisted per service, so selection is deterministic and fair across
  concurrent requests.
- Duplicate protection: unique `(mobile_number, service_id)` on `leads`; the same mobile number may
  submit for a different service.
- Inactive providers are skipped for both mandatory and pool positions.
- If capacity/availability blocks allocation, the lead remains `PENDING` and an open
  `pending_allocations` row is upserted with a failure reason. Admin retry runs distribution again;
  success resolves the pending row and returns `200`, still-blocked returns `422 ALLOCATION_PENDING`.

## Concurrency and Recovery

- A transaction-scoped PostgreSQL advisory lock (`pg_advisory_xact_lock(hashtext('prowider:allocation'))`)
  serializes allocation and payment quota reset critical sections.
- Provider quota rows are locked `FOR UPDATE`, incremented with a conditional update
  (`allocated_count < quota_limit`), and protected by a database `CHECK (allocated_count <= quota_limit)`.
- Duplicate enquiry and webhook events are protected by unique indexes and conflict handling.
- Verified scenarios: 12-way Service 1 exhaustion (10 allocated, 2 pending), 10-way mixed-service
  (all allocated), and 20-way mixed-service (17 allocated, 3 pending due to mandatory `PROV-001`
  reaching its quota), all with zero over-quota rows.
- Manual recovery: admin retries pending allocations and failed notifications from the dashboard or
  Testing Panel. There is no background worker/scheduler (see `KNOWN_LIMITATIONS.md`).

## Payments, Webhooks and Security

- Subscription plan (INR 999 / 10 leads): a signed-in provider or administrator can initiate a
  subscription, which creates a pending payment record and does not change quota.
- Webhook endpoint: `POST /api/webhook/payment-success` with `x-webhook-signature: sha256=<hmac>`.
- Signature verification uses HMAC-SHA256 over the exact raw body with `PAYMENT_WEBHOOK_SECRET` and
  timing-safe comparison. It runs **before** JSON or payload validation.
- Invalid signatures return `401 INVALID_SIGNATURE` and persist a rejected webhook event (with raw
  preview if unparseable) plus an audit log entry.
- Duplicate event IDs and duplicate/late deliveries return `200` with `duplicate: true`, add no
  side effects (including no second quota reset), and omit `monthlyQuota`/`leadsReceived`.
- On valid success: payment marked `SUCCESS`, older active subscriptions expired, request
  subscription activated for one month, provider active, current UTC quota reset to `0/10`, and the
  webhook event ID is linked in subscription history.
- On failure: existing active renewals/plans remain active with quota unchanged; if the provider
  had no active plan, the request subscription is `FAILED` and the provider becomes inactive/`FAILED`.
- A late success webhook for an already-`FAILED` payment is ignored idempotently; a new subscription
  request is required before activation or quota reset can occur.
- Public `POST /api/leads` and login have no rate limiting/CAPTCHA, and `/api/test/*` routes are
  always mounted (admin-protected). See `KNOWN_LIMITATIONS.md` for production hardening notes.

## Real-Time Updates

- Endpoint: `GET /api/events` (authenticated session required, `text/event-stream`).
- Events: `CONNECTED`, `LEAD_DISTRIBUTED`, `ALLOCATION_PENDING`, `PAYMENT_SUCCEEDED`,
  `PAYMENT_FAILED`, `SUBSCRIPTION_ACTIVATED`, `NOTIFICATION_UPDATED`, `PROVIDER_UPDATED`.
- 100-event in-memory replay buffer keyed by `lastEventId` / `Last-Event-ID`; 15-second heartbeat.
- Unknown/missing IDs replay nothing; the frontend refreshes dashboard and lead data on `CONNECTED`
  and on every business event, so missed events do not leave stale UI.
- Client reconnects with exponential backoff (`1.5×`, capped at `10s`) and de-duplicates event IDs.

## API Summary

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/services` | Public | List services |
| `POST` | `/api/leads` | Public | Submit enquiry and distribute to 3 providers |
| `POST` | `/api/auth/login` | Public | Create session cookie |
| `POST` | `/api/auth/logout` | Authenticated | Clear session |
| `GET` | `/api/auth/me` | Authenticated | Current user |
| `GET` | `/api/dashboard` | Authenticated | Summary KPIs, providers with quotas and received-lead lists, subscriptions, payments, pending |
| `GET` | `/api/leads`, `/api/leads/:id` | Authenticated | Paginated/filtered leads; lead details |
| `GET` | `/api/providers`, `/api/providers/:id` | Authenticated | Provider list/details with quota, leads, history |
| `PATCH` | `/api/providers/:id` | Admin | Activate/deactivate provider |
| `GET` | `/api/allocations/pending` | Authenticated | Open pending allocations (`{ pendingAllocations }`) |
| `POST` | `/api/allocations/:id/retry` | Admin | Retry pending allocation |
| `GET` | `/api/notifications` | Authenticated | Provider notification records |
| `POST` | `/api/notifications/:id/retry` | Admin | Retry failed notification |
| `GET` | `/api/subscriptions` | Authenticated | Subscription history |
| `POST` | `/api/subscribe` | Authenticated (provider/admin) | Create/reuse pending subscription/payment (provider-initiated or admin-initiated) |
| `GET` | `/api/audit-logs` | Admin | Audit trail |
| `POST` | `/api/webhook/payment-success` | HMAC signature | Payment success/failure webhook |
| `GET` | `/api/events` | Authenticated | SSE stream |
| `POST` | `/api/test/*` | Admin | Generate leads/bulk, simulate payments, quotas, webhook tests |

Full request/response schemas and error formats are in [`docs/API_DOCUMENTATION.md`](./docs/API_DOCUMENTATION.md).

## Screenshots

All screenshots were captured at 1440px against the local production build and hosted Supabase demo
data.

### Customer Enquiry
![Customer enquiry form](./screenshots/customer-enquiry.png)

### Provider Operations Dashboard
![Provider dashboard](./screenshots/provider-dashboard.png)

### Provider Sections with Quotas and Received Leads
![Provider dashboards](./screenshots/provider-dashboards.png)

### Provider Details
![Provider details](./screenshots/provider-details.png)

### Subscription and Quota
![Subscription panel](./screenshots/subscription.png)

### Assessment Testing Panel
![Testing panel](./screenshots/testing-panel.png)

### Real-Time Updates
![Realtime updates](./screenshots/realtime-updates.png)

## Testing and Verification

```bash
npm run typecheck   # backend tsc --noEmit + frontend tsc --noEmit
npm run lint        # backend eslint + frontend next lint
npm test            # resets backend/.env.test DB, migrates, seeds, runs 11 integration tests
npm run build       # backend + frontend production builds
```

Verified on 2026-12-22:

- Backend and frontend **typecheck, lint, and production builds passed**.
- `backend npm test`: **11/11 passing** on disposable `prowider_test`, covering initial setup (3
  services, 8 providers, mappings, quota 10), service rules, duplicate and concurrent duplicate
  enquiries, deterministic Feature 2 fairness and persisted rotation state, Feature 3 dashboard
  provider sections with quota and received-lead fields, quota exhaustion, 10-way/20-way
  mixed-service concurrency, webhook signature and idempotency (duplicate replay after real quota
  usage leaves quota unchanged), late-failure and late-success guards, failed-renewal and seeded
  active-plan preservation, quota reset, notification retry, inactive providers, and schema
  hardening.
- Feature 3 browser verification: `/dashboard` renders all 8 provider sections with monthly quota,
  total leads received, remaining quota, and received leads (customer name, mobile, city, service,
  description, date received); provider-section search, service filtering, and pagination passed.
- Feature 4 two-tab verification: submitting a Service 1 enquiry in a second tab updated the
  dashboard without reload; `Total Leads` refreshed `9 -> 10`, `PROV-001` received quota `3 -> 4`,
  remaining quota `7 -> 6`, and the new lead plus `New Lead Distributed` toast appeared live.
- Feature 5 browser/API verification: unauthenticated visitors redirect from `/test-tools` to
  `/login` and receive `401` on test/subscribe APIs; provider account created a pending payment for
  `PROV-004` and received `403`/redirect to `/unauthorized` for test tools; admin ran all four
  simulations. Success reset `PROV-001` to `0/10` and linked `evt_...` in subscription history; a
  new lead made quota `1/10`, and duplicate replay kept it `1/10` with zero extra audit rows;
  failed payment left `PROV-002` active (`8` active providers) with quota unchanged; invalid
  signature returned `401` and logged a rejected event. Hosted demo quota counters were realigned
  after verification.
- Recorded 20-way API QA on fresh test DB: **17 allocated / 3 pending**, `maxOverQuota: 0`,
  `PROV-001` at `10/10`; valid payment reset quota; pending retry allocated 3 providers; invalid
  signature `401`; duplicate webhook ignored; provider account `403`; unauthenticated `401`; SSE
  `CONNECTED`.
- Seven UI screenshots captured from the running production build.

Full evidence, commands, and gaps are in [`docs/TESTING_REPORT.md`](./docs/TESTING_REPORT.md).

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/PROJECT_OVERVIEW.md`](./docs/PROJECT_OVERVIEW.md) | Scope, features, roles, quick summary |
| [`docs/SYSTEM_ARCHITECTURE.md`](./docs/SYSTEM_ARCHITECTURE.md) | Components, request flow, design decisions |
| [`docs/DATABASE_ARCHITECTURE.md`](./docs/DATABASE_ARCHITECTURE.md) | Schema, tables, constraints, indexes, migrations |
| [`docs/ER_DIAGRAM.md`](./docs/ER_DIAGRAM.md) | Mermaid ER diagram and relationships |
| [`docs/API_DOCUMENTATION.md`](./docs/API_DOCUMENTATION.md) | All endpoints, payloads, errors |
| [`docs/LEAD_DISTRIBUTION_LOGIC.md`](./docs/LEAD_DISTRIBUTION_LOGIC.md) | Service matrix, rotation, quota, retry flow |
| [`docs/CONCURRENCY_HANDLING.md`](./docs/CONCURRENCY_HANDLING.md) | Locking strategy and race-condition proofs |
| [`docs/WEBHOOK_SECURITY.md`](./docs/WEBHOOK_SECURITY.md) | HMAC verification, idempotency, state transitions |
| [`docs/REALTIME_UPDATES.md`](./docs/REALTIME_UPDATES.md) | SSE protocol, replay, reconnect behavior |
| [`docs/ERROR_HANDLING_AND_RECOVERY.md`](./docs/ERROR_HANDLING_AND_RECOVERY.md) | Error responses, pending queues, retries |
| [`docs/AUTHENTICATION_AND_SECURITY.md`](./docs/AUTHENTICATION_AND_SECURITY.md) | Sessions, RBAC, route access matrix |
| [`docs/TESTING_REPORT.md`](./docs/TESTING_REPORT.md) | Tests, builds, API QA, screenshot verification |
| [`docs/INSTALLATION_GUIDE.md`](./docs/INSTALLATION_GUIDE.md) | Step-by-step setup and troubleshooting |
| [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md) | Topologies, env vars, migration and smoke steps |
| [`docs/SUBMISSION_CHECKLIST.md`](./docs/SUBMISSION_CHECKLIST.md) | Deliverable checklist and email draft |
| [`docs/KNOWN_LIMITATIONS.md`](./docs/KNOWN_LIMITATIONS.md) | Honest boundaries and deferred hardening |

## Deployment Status

**Not publicly deployed / not verified.**

- The workspace is not a git repository and has no remote.
- No deployment credentials were available; Vercel CLI authentication was invalid and no other
  deployment CLIs were configured.
- The app was verified with local production builds against the migrated hosted Supabase database.

To deploy, follow [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md), then update the
repository/live URLs in `README.md`, `docs/TESTING_REPORT.md`, and `docs/SUBMISSION_CHECKLIST.md`.
No live or repository URL is claimed in this submission.

## Known Limitations

Key boundaries (full list in [`docs/KNOWN_LIMITATIONS.md`](./docs/KNOWN_LIMITATIONS.md)):

- No public deployment, git history, CI pipeline, or deployment manifests.
- SSE state is in-process (single instance); horizontal scaling needs shared pub/sub.
- No rate limiting/CAPTCHA on public lead submission or login; no CSRF token; no security headers
  configured in Next.js.
- Notifications and payments are simulated; no real gateway/SMTP/SMS integration.
- Manual recovery only; no background scheduler for retries or subscription expiry.
- No automated frontend unit or committed E2E test suite; verification is typecheck, lint, build,
  manual flows, and screenshots.
- Admin test routes are always mounted (admin-protected); consider disabling via feature flag in a
  real production deployment.
#   p r o v i d e r  
 #   p r o v i d e r  
 