# Testing Report

Verification date: **2026-12-22**

## 1. Environment

| Item | Value |
| --- | --- |
| OS / shell | Windows, PowerShell 5.1 |
| Node.js / npm | `v22.23.1` / `10.9.8` |
| Framework | Next.js `15.1.3` (frontend + backend API) |
| Database | PostgreSQL 18 local (`prowider`, `prowider_test`), hosted Supabase via IPv4 session pooler |
| Backend port | `4000` |
| Frontend port | `3000` |
| ORM | Prisma `6.19.3` generated client (repository constraints `^6.2.1`) |

Disposable integration tests and API QA run against local `prowider_test`. The hosted Supabase
database was used for migration verification, production smoke checks, and UI screenshots.

## 2. Static Checks and Builds

All commands were run after the final code changes (light-only UI, SSE authentication, webhook
signature-first verification, Feature 3 dashboard provider sections, and Feature 4 live updates).

| Check | Command | Result |
| --- | --- | --- |
| Backend typecheck | `npx tsc --noEmit` in `backend/` | Passed |
| Backend lint | `npm run lint` in `backend/` | Passed |
| Backend production build | `npm run build` in `backend/` | Passed (sync + `prisma generate` + `next build`) |
| Frontend typecheck | `npx tsc --noEmit` / `npm run typecheck` in `frontend/` | Passed |
| Frontend lint | `npm run lint` in `frontend/` | Passed |
| Frontend production build | `npm run build` in `frontend/` | Passed; landing/login are static, dashboard/providers use client data |

> Note: running a Next.js dev server while executing `next build` overwrites `.next` with development
> artifacts. For production start, stop dev servers, rebuild, then run `next start`.

## 3. Automated Integration Suite

Command: `npm test` in `backend/` — **11 / 11 tests passing** on disposable `prowider_test`.

The suite resets the database, applies both migrations, seeds it, then exercises:

| # | Test | What is verified |
| --- | --- | --- |
| 1 | Initial setup | Exactly 3 services and 8 providers exist; each provider's service mappings match the assessment table; `monthlyQuota = 10`; all 8 current month quota rows have `quotaLimit = 10` |
| 2 | Service rules and duplicates | Service 1/2/3 mandatory + pool rules; exactly 3 providers per lead; duplicate mobile + service rejected; different service accepted; no duplicate assignments |
| 3 | Quota enforcement and pending queue | 12 simultaneous Service 1 leads on 10-slot quotas never exceed `quotaLimit`; exhausted leads create `pending_allocations` |
| 4 | 10-way and 20-way mixed-service concurrency | Deterministic concurrent distribution: 10/10 allocated on fresh quotas; 20-way yields 17 allocated and 3 pending with `PROV-001` capped at 10; every quota row remains within limit and pending rows are persisted |
| 5 | Webhook security and recovery | Valid signature processing; invalid signature rejection; duplicate event idempotency proven after simulated quota usage (`1/10` remains `1/10`, no extra event row, no `monthlyQuota` field); late failure after success ignored; late success after failed payment ignored; failed renewal and seeded active-plan preservation keep provider active with quota unchanged; success resets provider quota to `0/10` and expires older active subscriptions; pending retry allocates 3 providers without over-quota |
| 6 | Notification recovery | Simulated notification failure persists `FAILED`; admin retry marks `SENT` and increments retry count without duplicate assignments or extra quota consumption |
| 7 | Inactive provider exclusion | Inactive mandatory/pool providers are skipped; reactivating a provider allows pending lead retry to succeed |
| 8 | Schema hardening | Snake_case tables exist (legacy PascalCase names absent); expected indexes exist; `payments.amount` is `NUMERIC(10,2)` |
| 9 | Feature 1 concurrent duplicates | 8 simultaneous submissions with the same mobile number + Service 1: exactly 1 succeeds, 7 fail with `409 DUPLICATE_ENQUIRY`, and only 1 lead with 3 assignments exists; the same mobile number submitting Service 2 succeeds |
| 10 | Feature 2 distribution and rotation | Sequential deterministic checks over Service 1 (6 leads), Service 2 (3 leads), Service 3 (6 leads): exact mandatory providers, allowed pool only, exactly 3 distinct providers per lead, fair pool counts, persisted DB rotation cursor drives the next selection after a simulated restart, and rotation positions advance as documented |
| 11 | Feature 3 dashboard provider sections | `listProvidersWithLeads()` returns all 8 providers, each with monthly quota, leads received, remaining quota, and a received-leads array; every provider assigned the new lead exposes customer name, mobile number, city, service type, description, lead code, and a valid assigned timestamp for that lead |

### Concurrency scenarios covered

| Scenario | Expected | Result |
| --- | --- | --- |
| 12 concurrent Service 1 leads, quota reset | 10 allocated, 2 pending; `PROV-001` exactly 10; no over-quota | Passed in automated suite |
| 10 concurrent mixed-service leads, quota reset | 10 allocated; each lead gets 3 distinct providers | Passed in automated suite |
| 20 concurrent mixed-service leads, quota reset | 17 allocated, 3 pending (mandatory `PROV-001` reaches 10); quotas within limits | Passed in automated suite |

## 4. Recorded API QA Run

A separate API QA script was run earlier against a freshly reset/seeded local test database on
port `4100`. This run is recorded evidence; the full matrix was not repeated during the final
documentation/screenshot pass.

| Check | Observed result |
| --- | --- |
| Admin login and `/api/auth/me` | `200` |
| Baseline data | 0 leads, 8 providers, 80 total monthly capacity |
| `POST /api/test/generate-bulk { count: 20 }` | `17` allocated, `3` pending; `maxOverQuota: 0`; `PROV-001` at `10/10` |
| Simulated payment success | Subscription activated; `PROV-001` quota reset to `0/10` |
| Retry oldest pending allocation | `200` allocated to 3 providers; pending count `3 → 2` |
| Invalid webhook signature | Rejected with `401`; webhook event logged as rejected |
| Replay duplicate valid webhook | Ignored (`duplicate: true`), no repeated quota reset; later browser verification proved `1/10` usage stays `1/10` |
| Simulated payment failure on active renewal | `PROV-001` remained `active` with quota intact (`10` remaining) |
| Provider account calling admin test route | `403 FORBIDDEN` |
| Unauthenticated dashboard request | `401` |
| Authenticated SSE connection | `200 text/event-stream`; `CONNECTED` event received |

A dedicated 10-way live API run was not executed separately; 10-way and 20-way scenarios are both
covered by the automated integration suite. A separate 12-way Service 1 exhaustion test is also in
the automated suite.

## 5. Webhook and Auth Security Checks

| Control | Verification |
| --- | --- |
| Duplicate enquiry database guard | Unique index `leads_mobile_number_service_id_key` on `leads(mobile_number, service_id)`; verified in test DB and via concurrent API/service test (1 success, 7 `409` rejections) |
| Initial setup verification | Read-only checks on disposable test DB and hosted Supabase API: 3 services; 8 providers active with exact mappings; each `monthlyQuota = 10` and current `quotaLimit = 10` |
| Signature checked before payload parsing | Covered in `payment.service.ts` and integration test; forged payload returns `401` even if shape is invalid |
| Timing-safe HMAC comparison | `crypto.timingSafeEqual` over raw request body |
| Rejected webhook persistence | `webhook_events` row with `signatureValid=false`, `processingStatus=REJECTED`; audit log `WEBHOOK_REJECTION` |
| Idempotency | Unique `webhook_events.event_id`; duplicate returns `200 { duplicate: true }`; browser verification used a real lead to move `PROV-001` to `1/10` before replay and confirmed quota stayed `1/10` with zero extra audit rows and no `monthlyQuota` field |
| Success side effects | Payment `SUCCESS`, old active subscriptions expired, new active subscription, provider active, current UTC quota reset `0/10`; dashboard subscription history exposes the processing webhook event ID |
| Failure side effects | Attempt marked `FAILED`; existing active subscription/seeded active plan and provider state preserved on renewal failure; quota unchanged; late success event for failed payment ignored |
| SSE authentication | `/api/events` requires valid session via `requireAuth()`; unauthenticated connect returns `401` |
| Role checks | Provider can initiate a pending subscription request (browser-verified on `PROV-004`, quota unchanged) but cannot access `/test-tools` or `/api/test/*` (`/unauthorized` redirect, `403`); unauthenticated visitors redirect to `/login` and receive `401`; admin-only mutations/test routes enforced server-side |
| Feature 3 dashboard provider sections | Browser verification confirmed 8 provider sections, required quota/lead fields and columns, search, service filtering, reset, and pagination; API/DB shapes verified by automated test 11 |
| Feature 4 live dashboard updates | Two-tab browser verification confirmed SSE-driven updates without reload: enquiry confirmation in tab 2, live lead row and toast in tab 1, `Total Leads` `9 -> 10`, `PROV-001` received `3 -> 4`, remaining `7 -> 6` |
| Feature 5 subscription and webhook workflow | Browser/API run on the production build: provider requested `PROV-004` subscription (`201`, pending payment, quota unchanged); admin failed that request (`FAILED`, provider stayed active); UI "Simulate Payment Success" activated `PROV-001`, reset `0/10`, and linked `evt_...` in subscription history; a real Service 1 lead moved quota to `1/10`; "Duplicate Webhook Event" kept `1/10`, added zero audit rows, and omitted `monthlyQuota`; "Simulate Payment Failed" on `PROV-002` kept all 8 providers active with quota unchanged; "Invalid Webhook Signature" returned `401` and logged a rejected event; test controls and activity history rendered all actions |

## 6. UI and Screenshot Verification

Screenshots were captured with installed Google Chrome (headless, 1440px viewport) against the
local production build (`next start` on ports `3000`/`4000`) backed by hosted Supabase, using the
admin account. The enquiry form screenshot was pre-filled without submitting. The only browser
console message during capture was a `404` for a static resource; there were no page errors.

| File | Verified content |
| --- | --- |
| `screenshots/customer-enquiry.png` | Light public enquiry page with prefilled customer, mobile, city, service, and description fields |
| `screenshots/provider-dashboard.png` | Admin dashboard: 6 KPI cards, quota utilization bar chart, leads-by-service chart, provider overview cards, green `Live SSE: Connected` badge |
| `screenshots/provider-dashboards.png` | Feature 3 provider sections: shared received-lead search/service filter, all 8 providers in `/api/dashboard`, `PROV-001` section with monthly quota `10`, total received `5`, remaining quota `5`, required lead columns, and page `1 of 2` pagination |
| `screenshots/provider-details.png` | `Provider 1 (PROV-001)` detail page: monthly quota `10`, received `3`, remaining `7`, utilization `30%`, subscription card `Active` / `Succeeded`, received lead history |
| `screenshots/subscription.png` | Focused provider/subscription view showing active status, current quota `7/10`, and payment status `Succeeded` after a verified payment webhook |
| `screenshots/testing-panel.png` | Assessment Testing Panel after read-only `View Provider Quotas`: all test controls, successful JSON response, and activity history entry |
| `screenshots/realtime-updates.png` | Dashboard with `Live SSE: Connected` and toast `New Lead Distributed` for `LD-71150-C72C` distributed to Providers 5, 7, 8; KPI refreshed to 9 leads and 24 available slots |

Additional Feature 3/4 browser verification was executed against the running production build and
hosted Supabase data. It confirmed 8 rendered provider sections, received-lead search across
assigned providers, Service 1 filtering, filter reset, and `PROV-001` pagination after the live
enquiry (`5` received rows, page size `4`, page `1 of 2`). In a second tab, a new Service 1 enquiry
was submitted; the already-open dashboard updated with no reload (`load` count `0`), displayed the
new customer row in `PROV-001`, refreshed `Total Leads` `9 -> 10`, `PROV-001` received `3 -> 4` and
remaining quota `7 -> 6`, and showed the `New Lead Distributed` toast. The same values were then
confirmed from `/api/dashboard`. The hosted demo database now contains this additional verification
lead and previous demo/QA rows.

The hosted demo database was exercised interactively during screenshot capture and the Feature 5
browser/API verification (payment simulations, provider subscription request, lead generation, and
read-only quota inspection). Temporary Feature 5 verification leads were removed after the run, and
the hosted current-month quota counters were realigned to the existing assignment rows so the demo
received counts match received-lead lists; all 8 providers remain active and `ACTIVE`. Full
concurrency and security QA was kept on the disposable `prowider_test` database. Payment and
subscription history from the verification remains visible as webhook/payment audit evidence.

## 7. Deployment Verification

**Not performed / not verified.** The workspace was not a git repository, had no remote, and no
hosting credentials were available (`vercel whoami` returned an invalid token; no other deployment
CLIs configured). No public live URL exists. See `DEPLOYMENT_GUIDE.md` and `KNOWN_LIMITATIONS.md`.

## 8. Not Covered

- No automated frontend unit/component or committed E2E test suite; UI verification was typecheck,
  lint, production build, manual browser interaction, and screenshots.
- No sustained load/throughput test, multi-instance SSE test, or payment-gateway sandbox test.
- No formal accessibility (WCAG) audit.
- No public deployment smoke test because no deployment was performed.

## 9. Reproduction Commands

```bash
# From repository root
npm run setup
npm run db:migrate     # only after configuring backend/.env and backing up target DB
npm run typecheck
npm run lint
npm test               # resets local prowider_test defined in backend/.env.test
npm run build
npm run start:backend  # port 4000
npm run start:frontend # port 3000
```

See `INSTALLATION_GUIDE.md` for environment setup and `SUBMISSION_CHECKLIST.md` for final
delivery status.
