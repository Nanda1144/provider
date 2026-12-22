# Known Limitations

This document lists real, verified boundaries and intentionally deferred production hardening. Nothing here is presented as implemented.

## 1. Deployment and Repository

- **No public deployment URL.** No git remote or hosting credentials were available; Vercel CLI token was invalid. The app was verified locally against hosted Supabase and local disposable test database only. See `DEPLOYMENT_GUIDE.md`.
- **No committed git history or CI pipeline** in the submitted workspace. No automated GitHub Actions workflow, branch protection, or preview deployments exist.
- **No platform-specific deployment manifests** (`vercel.json`, `render.yaml`, Dockerfile, nginx config). Deployment relies on platform defaults and the documented two-project setup.

## 2. Real-Time Updates

- **In-process SSE state.** Client registry and 100-event replay buffer live in module memory. Multiple backend instances do not share broadcasts; clients connected to other instances miss events. Use Redis Pub/Sub or PostgreSQL `LISTEN/NOTIFY` before horizontal scaling.
- **Replay is bounded and exact-id based.** `getReplayEvents` replays only events after a `lastEventId` found in the current buffer. Missing/unknown IDs and server restarts replay nothing; the frontend mitigates this by refreshing dashboard/lead data on every `CONNECTED` event and business event.
- **Refresh-on-event load.** Each SSE event triggers full dashboard and lead reads rather than incremental client state patching. This favors correctness and simplicity over minimum request volume.
- **Active streams survive deactivation until disconnect/reconnect.** `requireAuth` runs when the SSE connection is established; an already-open stream is not forcibly closed if the user is deactivated mid-session.
- **No per-user event filtering.** Authenticated provider users receive the same broadcast stream as admins; data access controls apply to API reads. Events include limited operational identifiers/messages, not full customer records.

## 3. Security / Abuse Prevention

- **No rate limiting or CAPTCHA** on public `POST /api/leads` or login. Production should add platform or application-level throttling.
- **No CSRF token.** Protection relies on `SameSite=Lax`, JSON requests, and same-origin frontend proxy. Additional hardening is advisable for high-security deployments.
- **No password reset or change-password flow.** Users are seeded/configured via environment.
- **No session revocation list.** Logout clears the cookie; copied tokens remain valid until expiry (24h), deactivation/role change (DB check blocks), or `AUTH_SECRET` rotation.
- **No webhook timestamp/freshness window.** Replay is neutralized through unique event IDs and payment status checks, not timestamp tolerance.
- **Admin test routes are always mounted.** They are protected by admin auth, but a real production system may prefer a feature flag to disable `/api/test/*` outside demos.
- **Webhook failure edge case:** a failed payment marks the request subscription `FAILED`. The provider remains `ACTIVE` with quota unchanged if it had another `ACTIVE` subscription or already had an `ACTIVE` plan (including the seeded initial plan); otherwise it is marked subscription `FAILED` and inactive. A success webhook arriving after failure is ignored idempotently and requires a fresh subscription request.
- **No encryption at rest in application code or field-level encryption** for customer mobile numbers; reliance is on PostgreSQL/Supabase platform controls.
- **No security headers configuration** (CSP, HSTS, X-Frame-Options) in `next.config.ts`. TLS/HSTS should be configured at the hosting/proxy layer.

## 4. Notifications and Billing

- **Notifications are simulated.** No SMTP, SMS, or push provider is integrated. Delivery outcome is persisted as `SENT` or `FAILED` (simulated timeout), with admin retry.
- **Payment processing is webhook-driven simulation.** No real payment gateway SDK or checkout page exists; subscription requests are initiated by an authenticated provider or admin and resolved by signed webhook payloads or admin test tools.
- **No automatic expiry job.** Subscriptions store `startDate` and `endDate`, but no scheduler automatically expires them or deactivates providers after `endDate`. Renewal/success webhooks expire older active subscriptions.
- **Fixed plan pricing.** Payment amount defaults to `999.00` and quota `10`; no admin UI or API configures alternative plans.
- **Quota resets on successful payment** to `0/10` for the current UTC month regardless of prior usage, as required by the assessment. This can grant a fresh 10-lead allowance on renewal within the same month.

## 5. Recovery and Operations

- **Manual recovery only.** Pending allocations and failed notifications are retried by admin action; no background worker/scheduler performs automatic retries or periodic sweeps.
- **Unexpected allocation failures return 500** after persisting a pending row; the lead is recoverable but API callers see an error for that request.
- **Global allocation advisory lock** serializes all lead allocations and payment quota resets. Correctness is strong; throughput is limited for very high concurrent volumes.
- **No external monitoring/alerting or log aggregation.** Errors are logged to server console; audit logs and webhook events are stored in PostgreSQL.
- **No read replica / analytics database**; dashboard aggregates query primary PostgreSQL directly.

## 6. Product / UI Scope

- **Navigation structure:** dashboard uses tabs (Leads, Pending, Notifications, Subscriptions) and provider cards/table on one dashboard route; there is no separate `/leads` or `/providers` index page. Provider details are at `/providers/[id]`.
- **Provider accounts can initiate pending subscription requests.** The seeded provider login can view operations data and create/reuse a pending subscription/payment for a provider. Activation still requires a signed webhook. Providers cannot activate/deactivate providers, access `/test-tools` or `/api/test/*`, or retry allocations/notifications; those remain admin-only.
- **Public enquiry form is the only public workflow;** there is no customer account, quote comparison, or provider marketplace UI.
- **No dark mode.** The UI is intentionally light-only per project direction (`color-scheme: light`, no dark variants).
- **No rich text or file attachments** in enquiries; description is plain text limited to 1000 characters.
- **Accessibility:** semantic labels, focus rings, and status roles are implemented, but no formal WCAG audit or screen-reader test was performed.

## 7. Testing Scope

- Automated backend integration tests cover initial setup (3 services, 8 providers, mappings, quota 10), distribution, quota enforcement, concurrent duplicate-enquiry enforcement, concurrency (12-way Service 1, 10-way and 20-way mixed-service), webhook signature/idempotency/failure, notification retry, inactive providers, and schema constraints.
- There is **no automated frontend unit/component test suite** (no Jest/Vitest/Testing Library) and no committed Playwright/Cypress E2E suite. Frontend verification is typecheck, lint, production build, and manually captured/QA flows.
- Load testing at sustained production volume and multi-instance SSE behavior were not executed.
- Hosted Supabase verification was manual (login, dashboard, read APIs, SSE connect) using the existing seeded admin account; no production traffic simulation was run.

## 8. Data and Environment

- Local development credentials and placeholder examples are intentionally not production secrets; production requires fresh values.
- Hosted Supabase uses the IPv4 session pooler because the direct hostname was IPv6-only in this network. Other networks may reach direct/transaction poolers differently.
- Transaction pooler (`6543`) behavior was not validated end-to-end with this app; only the session pooler (`5432`) was verified locally.
- Earlier duplicate empty folders were removed, but `backend/prisma/` remains as a generated mirror. Editing it directly would be overwritten by `sync-database.mjs`.
