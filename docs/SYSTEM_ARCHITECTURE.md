# System Architecture

## 1. High-Level Topology

```mermaid
flowchart LR
  subgraph Browser["Browser (light-only UI)"]
    Public["Landing / Enquiry Form"]
    Login["Login Page"]
    Dashboard["Dashboard + Provider Detail"]
    Tools["Admin Test Tools"]
    Hooks["React hooks + API client"]
  end

  subgraph Frontend["frontend/ Next.js :3000"]
    Pages["App Router pages"]
    Rewrite["/api/* rewrite to BACKEND_URL"]
  end

  subgraph Backend["backend/ Next.js API :4000"]
    Routes["Route handlers"]
    Auth["auth.ts + validation"]
    Services["Domain services"]
    SSE["SSE event service"]
    Prisma["Prisma Client"]
  end

  DB[("PostgreSQL / Supabase")]
  PG["Payment gateway / webhook sender"]

  Public --> Pages
  Login --> Hooks
  Dashboard --> Hooks
  Tools --> Hooks
  Hooks -->|"/api/*"| Rewrite
  Rewrite --> Routes
  Pages --> Rewrite
  Routes --> Auth
  Routes --> Services
  Services --> Prisma
  Services --> SSE
  SSE -->|"text/event-stream"| Hooks
  Prisma --> DB
  PG -->|"signed POST webhook"| Routes
```

### Runtime processes

| Process | Port | Responsibility |
| :--- | :--- | :--- |
| Frontend (`npm run dev` / `npm run start`) | `3000` | Pages, client components, API rewrite proxy |
| Backend (`npm run dev` / `npm run start`) | `4000` | API, SSE stream, business transactions |
| PostgreSQL | `5432` local / Supabase pooler | Durable state and constraints |

In local development the frontend `next.config.ts` rewrites `/api/:path*` to `${BACKEND_URL}/api/:path*`, defaulting to `http://127.0.0.1:4000`. Browser requests therefore remain same-origin, which keeps the HttpOnly session cookie simple and avoids browser CORS exposure.

## 2. Frontend Architecture

### App Router pages

| Route | Type | Purpose |
| :--- | :--- | :--- |
| `/` | Server component | Light-theme marketing overview, allocation flow, navigation |
| `/login` | Client component | Email/password login; redirects to `/dashboard` |
| `/request-service` | Server component + client form | Public customer enquiry form |
| `/dashboard` | Client component | Provider operations dashboard, tabs, charts, filters |
| `/providers/[id]` | Client component | Provider detail, quotas, assignments, subscription |
| `/test-tools` | Client component | Admin-only testing panel |
| `/unauthorized` | Server component | Access-denied fallback |

### Client data flow

- `hooks/use-auth.ts` calls `/api/auth/me`, exposes `user`, `loading`, and `logout`, and redirects unauthenticated users to `/login` (or unauthorized users for admin-only pages).
- `hooks/use-dashboard.ts` loads `/api/dashboard` and exposes `refresh(silent)`.
- `hooks/use-leads.ts` manages search/filter/pagination state for `/api/leads` and exposes `refresh`.
- `hooks/use-realtime.ts` opens an authenticated `EventSource` to `/api/events`, tracks `connecting | connected | reconnecting | disconnected`, deduplicates by `eventId`, and invokes a callback for each parsed event.
- `lib/api-client.ts` centralizes JSON requests, credentials, error normalization (`ApiError`), and optional 401 redirect behavior.
- Dashboard and provider detail pages refresh their data on SSE events, including on reconnect, so missed events cannot leave stale UI.

### UI design system

- Tailwind tokens are declared as light-only HSL CSS variables in `app/globals.css` (`color-scheme: light`).
- `tailwind.config.ts` has no dark mode toggle and no dark theme variants.
- Shared primitives: `Button`, `Card`, `Badge`, `Input`, `Textarea`, `StatusBadge`, `QuotaProgress`, `SearchBar`, `FilterDropdown`, `Pagination`, `EmptyState`, `ErrorState`, `LoadingSkeleton`, `NotificationToast`, `ConfirmationDialog`.
- Layout shell: white sidebar (`Sidebar.tsx`), white translucent header (`Header.tsx`), responsive main area with `max-w-7xl`.
- Colors: blue-700 primary actions/brand, slate neutral surfaces, emerald success, amber warning, red destructive.

## 3. Backend Architecture

### Layering

| Layer | Files | Responsibility |
| :--- | :--- | :--- |
| HTTP routes | `backend/app/api/**/route.ts` | Parse requests, call auth/validation/services, shape responses |
| Auth and security | `backend/lib/auth.ts` | Session token signing/verification, DB active/role re-check, webhook HMAC |
| Validation | `backend/lib/validation/schemas.ts` | Zod schemas for leads, login, subscriptions, bulk tests |
| Error envelope | `backend/lib/errors/index.ts` | `ok()`, `fail()`, `handleApiError()`, Prisma/Zod mapping |
| Domain services | `backend/lib/services/*.ts` | Lead distribution, subscriptions, payments, notifications, provider updates |
| Events | `backend/lib/services/event.service.ts` | In-process SSE client registry and 100-event replay buffer |
| Database | `backend/lib/prisma.ts` | Singleton Prisma Client |

### Service responsibilities

- **`lead.service.ts`** - create lead (duplicate handling), call `distributeLeadById`, query paginated leads, build API lead projections including assigned provider names.
- **`distribution.service.ts`** - allocation rules, advisory lock, quota row creation/locking, rotation cursor, transactional assignment creation, pending allocation upsert, notification creation, retry-safe distribution.
- **`payment.service.ts`** - webhook signature verification, idempotent event persistence, payment/subscription state transition, quota reset, event broadcasts.
- **`subscription.service.ts`** - admin subscription request with pending subscription/payment; reuses logical pending flow.
- **`notification.service.ts`** - persists delivery attempts, supports simulated failure for testing, admin retry with idempotence for `SENT` rows.
- **`provider.service.ts`** - provider activation with audit log and SSE broadcast.
- **`event.service.ts`** - `broadcastEvent`, `addSseClient`, `removeSseClient`, `getReplayEvents`, `formatSseEvent`.

## 4. Key Request Flows

### A. Customer submits an enquiry

1. Browser posts JSON to `POST /api/leads` (via frontend rewrite).
2. Zod validates the payload. The service resolves `serviceType` or `serviceId` to a service.
3. Lead creation attempts an insert. A `P2002` unique violation on `(mobile_number, service_id)` becomes `409 DUPLICATE_ENQUIRY`.
4. `distributeLeadById` runs a Prisma transaction:
   - acquires transaction advisory lock `prowider:allocation`;
   - checks if already distributed;
   - ensures and locks provider quota rows;
   - evaluates mandatory and pool eligibility;
   - selects providers via persisted rotation cursor;
   - inserts three assignments, increments quotas, updates rotation, creates notifications, marks lead `DISTRIBUTED`.
5. If allocation fails due to capacity or inactive mandatory provider, the lead remains `PENDING` and `pending_allocations` is upserted. No partial assignments or quota increments are committed.
6. After commit, SSE events are broadcast and the API returns `201` with lead, providers, and `distributionStatus`.

### B. Dashboard loads and stays live

1. `useAuth` calls `/api/auth/me`; `requireAuth` validates the signed cookie and re-checks the user row.
2. `useDashboard` and `useLeads` call `/api/dashboard` and `/api/leads`.
3. `useRealtime` opens `GET /api/events`.
4. On every SSE event, dashboard hooks call silent refresh; missing events during disconnect are recovered because reconnect also triggers refresh.
5. The server emits `: keepalive` every 15 seconds and removes clients when the stream cancels.

### C. Payment webhook

1. Payment provider sends raw JSON to `POST /api/webhook/payment-success` with `x-webhook-signature`.
2. Signature is verified before payload validation; invalid signatures are stored as `REJECTED` and return `401`.
3. For valid payloads, the referenced payment is loaded by `transactionReference` (404 if absent).
4. A transaction acquires the allocation advisory lock, inserts the event with `skipDuplicates`, and locks the payment row `FOR UPDATE`.
5. Success activates the subscription, expires older active subscriptions, updates provider, resets current UTC quota, and marks the event `PROCESSED`.
6. Duplicate event IDs or already-processed payment states return `200` with `duplicate: true` without repeating side effects.
7. Post-commit SSE broadcasts notify open dashboards.

## 5. Data and Environment Boundaries

- Browser never talks directly to PostgreSQL; all access is through backend route handlers with Prisma.
- `AUTH_SECRET` and `PAYMENT_WEBHOOK_SECRET` must be at least 16 characters; missing configuration fails closed for auth/signing operations.
- `DATABASE_URL` is used at runtime; `DIRECT_URL` is used by Prisma Migrate. The hosted Supabase setup uses the IPv4 session pooler on port `5432` with `connection_limit=5&pool_timeout=30&sslmode=require`.
- `backend/prisma/` mirrors `database/prisma/`; `npm run build`, `npm test`, `npm run prisma:*` invoke the sync script first.
- SSE state is process-local. One backend process is assumed for real-time delivery; horizontal scaling requires a shared broker (Redis Pub/Sub or PostgreSQL `LISTEN/NOTIFY`). This is documented in `KNOWN_LIMITATIONS.md`.

## 6. Architectural Decisions and Trade-offs

| Decision | Reason | Trade-off |
| :--- | :--- | :--- |
| Single database advisory lock for allocation and quota resets | Simple, correct serialization across services and payment resets | Allocation writes are serialized throughput-wise; acceptable at assessment scale |
| Persisted rotation cursor per service | Fairness survives restarts and deployment | Cursor updates serialized inside allocation transaction |
| No partial distribution | Mandatory/3-provider rule remains strict and predictable | Leads can stay pending until capacity returns |
| Separate Next.js frontend/backend | Clear API boundary, independent builds, easy proxy in dev | Two processes to deploy and configure |
| In-process SSE registry | Zero extra infrastructure for assessment | Not shared across multiple backend instances |
| Prisma mirror in `backend/prisma` | Prisma CLI resolves schema/migrations relative to backend project | Canonical files must be synced via script; CI/build does this automatically |
