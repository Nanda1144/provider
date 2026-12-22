# Project Overview

## 1. Project Summary

**Prowider** is a B2B lead generation, automatic three-provider distribution, subscription billing, and real-time operations dashboard built for the Book My Packers / Prowider assessment.

A customer submits a service enquiry through a public form. The backend validates it, rejects duplicate mobile-number/service pairs, selects exactly three eligible providers under service-specific rules, reserves monthly quota atomically, records the delivery, and broadcasts the result over Server-Sent Events (SSE). Administrators manage providers, recover pending allocations and failed notifications, and exercise payment webhook flows through a dedicated testing panel.

The application is implemented as two Next.js 15 projects backed by PostgreSQL and Prisma:

- `frontend/` - customer and provider-facing web UI on port `3000`.
- `backend/` - REST API, authentication, business services, SSE, and tests on port `4000`.
- `database/prisma/` - the single canonical Prisma schema, migrations, and seed.
- `backend/prisma/` - generated runtime mirror refreshed from `database/prisma/`.

## 2. Actors and Access

| Actor | Authentication | Capabilities |
| :--- | :--- | :--- |
| Customer / public visitor | None | View landing page and services, submit a service enquiry |
| Provider viewer | Session cookie (`PROVIDER`) | View dashboard, leads, providers, provider details, quotas, notifications, SSE stream, and initiate pending subscription requests |
| Administrator | Session cookie (`ADMIN`) | All read access plus provider activation, allocation retry, notification retry, subscription requests, webhook tests, and bulk lead generation |
| Payment gateway | HMAC SHA-256 signature | Deliver signed success/failure callbacks to the webhook endpoint |

The seeded demo accounts come from `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PROVIDER_EMAIL`, and `PROVIDER_PASSWORD`. Credentials are never hard-coded in application source and are not reproduced in this documentation.

## 3. Core Business Rules

| Service | Mandatory providers | Rotating pool | Required from pool | Total assignments |
| :--- | :--- | :--- | :--- | :--- |
| Service 1 | `PROV-001` | `PROV-002`, `PROV-003`, `PROV-004` | 2 | 3 |
| Service 2 | `PROV-005` | `PROV-006`, `PROV-007`, `PROV-008` | 2 | 3 |
| Service 3 | `PROV-001`, `PROV-004` | All eight providers minus mandatory selections for eligibility | 1 | 3 |

Additional rules:

- Every provider has a monthly quota of `10` leads, tracked per provider per UTC month in `provider_quotas`.
- A provider must be active, cover the requested service, and have remaining quota to be selected.
- If a mandatory provider is inactive, does not offer the service, or has exhausted quota, the lead is not partially assigned. It remains `PENDING`, and a `pending_allocations` recovery row is created or updated.
- If fewer than three eligible providers are available, the same all-or-nothing pending behavior applies.
- Duplicate enquiries are blocked by the database unique constraint on `(mobile_number, service_id)`; a different service for the same mobile number is allowed.
- Rotation position is persisted per service in `allocation_rotations`, so fairness survives process restarts.
- A successful payment webhook activates the subscription and resets the current month ledger to `allocated_count = 0`, `quota_limit = 10`.
- A failed payment webhook records the attempt as `FAILED` and does not remove an existing active subscription/plan or consume quota.
- A late success webhook for a failed payment is ignored; a new subscription request is required to activate it.

## 4. Implemented Features

### Customer enquiry
- Public form with React Hook Form and Zod validation.
- Fields: customer name, 10-digit mobile number, city, service type, requirement description.
- Immediate success state showing lead code and assigned provider names, or pending-allocation reason.
- Duplicate protection with meaningful `409` error feedback.

### Provider operations dashboard
- Summary stat cards for leads, providers, active providers, pending allocations, quota utilisation, and active subscriptions.
- Provider cards and table views with quota progress.
- Lead table with server-side search, service filter, provider filter, date filter, and pagination.
- Operations tabs for pending allocations, notifications, and subscriptions.
- Provider detail page showing profile, quota history, assignments, and subscription controls.
- Responsive light-only UI with collapsible mobile sidebar.

### Recovery and notifications
- `pending_allocations` queue with attempt tracking and resolution timestamps.
- Admin retry endpoint that resolves a pending lead when capacity is restored.
- Notification record per assignment/provider; failed notifications can be retried without creating a duplicate assignment or consuming quota again.

### Subscription and payment handling
- Provider- or admin-initiated subscription request creates a `PENDING` payment/subscription without changing quota.
- Signed webhook callback verifies HMAC SHA-256 over the raw body with timing-safe comparison.
- Rejected signatures are logged as `REJECTED` webhook events and return `401`.
- Duplicate event IDs and duplicate/late deliveries return `200` with `duplicate: true`, add no side effects, and do not reset quota again.
- Late failure events cannot downgrade a successful payment; late success events cannot activate a failed payment.
- Successful subscriptions expire older active subscriptions for that provider, reset current quota, and link the processing event ID in subscription history.
- Failed payments preserve an existing active renewal/seeded active plan; only a provider with no active plan is marked `FAILED`/inactive.

### Real-time updates
- Authenticated SSE endpoint with 15-second heartbeats.
- Event types include lead, allocation, payment, subscription, provider, and notification events.
- Replay buffer of the last 100 events via `Last-Event-ID` or `lastEventId`.
- Frontend auto-reconnects and refreshes dashboard/lead data on every event to avoid stale state.

### Administration and testing panel
Admin-only controls for:
- Generate one lead (optionally simulating notification failure).
- Generate 10 or 20 simultaneous leads, or a custom batch up to 25.
- Payment success, payment failure, duplicate webhook replay, and invalid-signature tests.
- Quota snapshot inspection and action response history.

## 5. Technology Stack

| Layer | Technology |
| :--- | :--- |
| Frontend framework | Next.js `15.1.3` App Router, React `19`, TypeScript |
| UI and charts | Tailwind CSS `3.4`, Lucide React, Recharts |
| Forms and validation | React Hook Form, `@hookform/resolvers`, Zod |
| Backend framework | Next.js API Routes, TypeScript, Zod |
| Authentication | HMAC-signed HttpOnly cookie, `bcryptjs` password hashes |
| Database | PostgreSQL (hosted Supabase through IPv4 session pooler; local PostgreSQL supported) |
| ORM | Prisma `6.2.1` |
| Real-time | Server-Sent Events (in-process registry and replay buffer) |
| Tests | Node.js test runner with `tsx`, Prisma against disposable `prowider_test` database |

## 6. Repository Structure

```text
assign 1n/
  backend/                 # API app, services, auth, scripts, tests
    app/api/               # Route handlers
    lib/                  # Auth, Prisma client, validation, domain services
    prisma/                # Generated mirror of database/prisma
    scripts/sync-database.mjs
    tests/integration.test.ts
  frontend/                # Next.js UI
    app/                   # Pages (landing, login, request, dashboard, providers, test tools)
    components/            # Layout, forms, tables, charts, common UI
    hooks/                 # Auth, dashboard, leads, SSE
    lib/                   # API client, constants, validation, utilities
  database/                # Canonical Prisma schema, migrations, seed, env example
  docs/                    # Complete project documentation (this folder)
  screenshots/             # Verified UI screenshots
  README.md                # Single comprehensive root guide
```

`backend/prisma/` is generated and must not be hand-edited. `backend/scripts/sync-database.mjs` copies the canonical schema, seed, and migrations into it before every Prisma, build, seed, and test command.

## 7. Verified Runtime State

- Hosted Supabase schema contains both migrations, including the hardening migration, with existing data preserved.
- Local disposable `prowider_test` database is reset, migrated, and seeded by `npm test`.
- Backend integration suite: 11 tests passing, including initial setup, concurrent duplicate-enquiry enforcement, deterministic Feature 2 rule/fairness/persistent-rotation checks, Feature 3 dashboard provider-section payload checks, and 12-way, 10-way, and 20-way simultaneous distribution assertions.
- Dashboard verification: all 8 provider sections render quota and received-lead lists with search, service filtering, and pagination; a two-tab enquiry submission triggers live SSE updates without page reload (`Total Leads` 9 -> 10, `PROV-001` received 3 -> 4, remaining 7 -> 6).
- Frontend and backend typechecks, lint, and production builds are executed as part of final verification (see `TESTING_REPORT.md`).
- Public live deployment: **not deployed / not verified** due to missing repository remote and hosting credentials. See `DEPLOYMENT_GUIDE.md` and `KNOWN_LIMITATIONS.md`.

## 8. Documentation Map

- [System Architecture](./SYSTEM_ARCHITECTURE.md)
- [Database Architecture](./DATABASE_ARCHITECTURE.md)
- [ER Diagram](./ER_DIAGRAM.md)
- [API Documentation](./API_DOCUMENTATION.md)
- [Lead Distribution Logic](./LEAD_DISTRIBUTION_LOGIC.md)
- [Concurrency Handling](./CONCURRENCY_HANDLING.md)
- [Webhook Security](./WEBHOOK_SECURITY.md)
- [Realtime Updates](./REALTIME_UPDATES.md)
- [Error Handling and Recovery](./ERROR_HANDLING_AND_RECOVERY.md)
- [Authentication and Security](./AUTHENTICATION_AND_SECURITY.md)
- [Testing Report](./TESTING_REPORT.md)
- [Deployment Guide](./DEPLOYMENT_GUIDE.md)
- [Installation Guide](./INSTALLATION_GUIDE.md)
- [Submission Checklist](./SUBMISSION_CHECKLIST.md)
- [Known Limitations](./KNOWN_LIMITATIONS.md)
