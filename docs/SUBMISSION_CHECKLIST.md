# Submission Checklist

Verification date: **2026-12-22**  
Submission: **Book My Packers — Prowider Assessment**

## 1. Deliverable Status

| Area | Status | Evidence / Notes |
| --- | --- | --- |
| Source code (frontend, backend, canonical database) | Done | `frontend/`, `backend/`, `database/` |
| Consolidated documentation pack | Done | 16 files in `docs/` |
| Root README | Done | `README.md` |
| Root helper scripts | Done | `package.json` |
| Root environment template | Done | `.env.example` documents backend and frontend variables |
| Root gitignore | Done | `.gitignore` ignores local env files and build artifacts |
| Verified UI screenshots (7) | Done | `screenshots/` |
| Backend integration tests | Passing | 11/11 on local disposable `prowider_test` |
| Typecheck, lint, production builds | Passing | Backend and frontend; see `TESTING_REPORT.md` |
| Hosted Supabase migration | Done | Both migrations applied; pre-migration backup retained; data preserved at migration time |
| Git repository initialized | Not done | Workspace is not a git repository; no commit history or remote |
| Public live deployment | **Not done / not verified** | No hosting credentials or remote; no public URL claimed |
| CI/CD pipeline | Not done | No GitHub Actions or other CI configuration |

## 2. Required Documentation (`docs/`)

- [x] `PROJECT_OVERVIEW.md`
- [x] `SYSTEM_ARCHITECTURE.md`
- [x] `DATABASE_ARCHITECTURE.md`
- [x] `ER_DIAGRAM.md`
- [x] `API_DOCUMENTATION.md`
- [x] `LEAD_DISTRIBUTION_LOGIC.md`
- [x] `CONCURRENCY_HANDLING.md`
- [x] `WEBHOOK_SECURITY.md`
- [x] `REALTIME_UPDATES.md`
- [x] `ERROR_HANDLING_AND_RECOVERY.md`
- [x] `AUTHENTICATION_AND_SECURITY.md`
- [x] `TESTING_REPORT.md`
- [x] `DEPLOYMENT_GUIDE.md`
- [x] `INSTALLATION_GUIDE.md`
- [x] `SUBMISSION_CHECKLIST.md`
- [x] `KNOWN_LIMITATIONS.md`

Superseded duplicate documentation folders (`doc/`, `docs/database/`) were removed to avoid
conflicting sources of truth.

## 3. Required Screenshots (`screenshots/`)

- [x] `customer-enquiry.png` — public enquiry form, prefilled
- [x] `provider-dashboard.png` — admin dashboard with KPIs, charts, provider cards, SSE connected
- [x] `provider-dashboards.png` — all-provider sections with quotas, received leads, search/filter and pagination
- [x] `provider-details.png` — `PROV-001` details with quota, utilization, subscription and lead history
- [x] `testing-panel.png` — Assessment Testing Panel with quota response and activity history
- [x] `subscription.png` — subscription/quota panel showing active `Succeeded` payment state
- [x] `realtime-updates.png` — live SSE toast `New Lead Distributed` with refreshed KPIs

## 4. Functional Verification

- [x] Public enquiry creates a lead and distributes to exactly 3 eligible providers (Service 1/2/3 rules).
- [x] Duplicate mobile + service is rejected (including concurrent submissions at DB level); same mobile with another service is accepted.
- [x] Initial setup verified: 3 services, 8 providers, exact service mappings, monthly quota 10.
- [x] Feature 2 verified: Service 1 (`PROV-001` + 2 of `PROV-002/003/004`), Service 2 (`PROV-005` + 2 of `PROV-006/007/008`), Service 3 (`PROV-001`/`PROV-004` + 1 of `PROV-002/003/005/006/007/008`); exactly 3 distinct providers per lead; fair rotation with persisted DB cursor; max 10/month; inactive providers excluded; pending reason recorded when mandatory provider unavailable.
- [x] Feature 3 verified: `/dashboard` renders all 8 provider sections with provider name, services offered, monthly quota, total leads received, remaining quota, and received lead list (customer name, mobile number, city, service type, description, date received); provider-section search, service filtering, and pagination verified in browser; automated test 11 verifies `/api/dashboard` provider payload.
- [x] Feature 4 verified: submitting a Service 1 enquiry in a second browser tab updated the open dashboard without reload via SSE; new lead row and toast appeared, `Total Leads` updated `9 -> 10`, `PROV-001` total received `3 -> 4`, remaining quota `7 -> 6`; identical values confirmed from `/api/dashboard`.
- [x] Feature 5 verified: provider account requested a subscription (`PROV-004`) producing a pending payment with no quota change; admin `/test-tools` simulation buttons covered successful payment (subscription activated, quota `0/10`, webhook event ID linked in history), failed payment (provider stayed active, quota unchanged), duplicate replay after real quota usage (`1/10` stayed `1/10`, no audit row added, no `monthlyQuota` field), and invalid signature (`401`, rejected event logged).
- [x] Feature 5 protection verified: unauthenticated `/test-tools` redirects to `/login` and `/api/test/*`/`/api/subscribe` return `401`; provider `/test-tools` redirects to `/unauthorized` and `/api/test/*` returns `403`; all four simulation buttons and admin activity history render for admin only.
- [x] Late success after a failed payment is ignored idempotently; a fresh subscription request is required for activation/reset.
- [x] Dashboard subscription history exposes the processing webhook event ID and human-readable payment audit messages.
- [x] Provider monthly quota is 10; no allocation exceeds quota.
- [x] Exhausted capacity creates `pending_allocations`; admin retry allocates 3 providers after capacity returns.
- [x] Inactive providers are excluded; reactivated providers can receive retried leads.
- [x] 12-way Service 1 concurrency: 10 allocated, 2 pending, no over-quota (automated).
- [x] 10-way mixed-service concurrency: 10 allocated (automated).
- [x] 20-way mixed-service concurrency: 17 allocated, 3 pending, no over-quota (automated + recorded API QA).
- [x] Webhook HMAC verification rejects forged signatures with `401` and logs rejected event.
- [x] Duplicate webhook event is ignored idempotently without a second quota reset.
- [x] Successful payment activates subscription and resets quota to `0/10`.
- [x] Failed renewal and seeded active-plan attempts preserve an existing active provider and quota; late success on failed payment is ignored.
- [x] Notification failure persists and admin retry delivers without duplicate assignments/quota use.
- [x] Provider viewer cannot access admin-only test routes (`403`); unauthenticated dashboard access returns `401`.
- [x] SSE stream requires authentication and delivers `CONNECTED` plus business events.
- [x] UI is light-only and verified at desktop viewport.

## 5. Before Sending / Deploying

- [ ] Initialize git, verify no `.env`/secret/backup files are staged, and push to a repository:
  ```bash
  git init
  git add .
  git status
  git commit -m "Prowider assessment submission"
  git branch -M main
  git remote add origin <repository-url>
  git push -u origin main
  ```
- [ ] Deploy backend (port 4000 service) and frontend (port 3000 service) using `DEPLOYMENT_GUIDE.md`.
- [ ] Configure production environment variables and run `prisma migrate deploy` against a backed-up database.
- [ ] Set frontend `BACKEND_URL` to the deployed backend URL and `NEXT_PUBLIC_APP_URL` to the frontend URL.
- [ ] Update this checklist with verified repository URL and live URLs.
- [ ] Re-run read-only production smoke checks: login, enquiry, dashboard, provider details, SSE, test-tools quota view.

> Repository URL and live URLs are intentionally left blank because neither exists yet. Do not
> send placeholder links as if they were live.

## 6. Submission Email Draft

Send after completing the repository/deployment items above and replacing the bracketed fields.
If the portal does not require a live URL, remove that line and state clearly that deployment was
not performed.

```text
Subject: Book My Packers — Prowider Assessment Submission — [Your Name]

Hello Book My Packers Team,

Please find my submission for the Prowider assessment below.

Repository: [REPOSITORY_URL]
Live application: [FRONTEND_URL] (backend API: [BACKEND_URL])
Documentation: [REPOSITORY_URL]/tree/main/docs
Screenshots: [REPOSITORY_URL]/tree/main/screenshots

What is included:
- Customer enquiry form with automatic distribution to three eligible providers
- Lead distribution rules for Service 1, Service 2, and Service 3, including mandatory providers
- Monthly provider quota enforcement (10 leads), pending-allocation recovery, and admin retry
- Admin dashboard with all-provider quota/received-lead sections, search, service filtering, pagination, and live SSE updates
- Lead management with server-side search/filter/pagination, notifications, pending allocations, and subscription/payment visibility
- HMAC-SHA256 webhook verification, duplicate-event idempotency, and quota reset on verified payment
- Authenticated real-time SSE updates with reconnect handling
- Assessment Testing Panel for concurrency, webhook, quota, and recovery verification

Verification summary:
- Backend integration suite: 11/11 passing on a disposable PostgreSQL database, including 12-way,
  10-way, and 20-way concurrency scenarios plus dashboard provider-section payload checks
- Feature 3/4 browser checks: 8 provider sections, search/filter/pagination, two-tab live update
  without reload (`Total Leads` 9 -> 10, `PROV-001` received 3 -> 4, remaining 7 -> 6)
- Recorded 20-way API QA: 17 allocated, 3 pending, no quota exceeded
- Backend and frontend typecheck, lint, and production builds passed
- Documentation and seven verified UI screenshots are included in the repository

Deployment status: [choose one]
- Deployed and verified at the URLs above.
- / Not deployed: no hosting credentials or git remote were available in the workspace; the app
  was verified locally against a migrated hosted PostgreSQL database. Deployment steps are
  documented in docs/DEPLOYMENT_GUIDE.md.

Known limitations and production hardening notes are listed in docs/KNOWN_LIMITATIONS.md.

Thank you for your time and consideration.

Best regards,
[Your Name]
[Phone] | [Email]
```

## 7. Sign-off

| Item | Status |
| --- | --- |
| Documentation complete | Yes |
| Screenshots complete | Yes |
| Automated verification complete | Yes |
| Hosted database migrated | Yes |
| Public deployment verified | No — blocked by missing git remote/credentials |
| Submission sent | Not sent — awaiting repository/deployment details |
