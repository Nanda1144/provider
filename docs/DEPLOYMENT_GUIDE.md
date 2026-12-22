# Deployment Guide

## 1. Current Deployment Status

**Live deployment: NOT DEPLOYED / NOT VERIFIED.**

The application was built and run locally against the hosted Supabase database, but no public URL exists. Verification performed on 2026-12-22:

- Project directory is **not a git repository** and has no configured remote.
- No deployment environment variables (`VERCEL_TOKEN`, `RENDER_API_KEY`, `RAILWAY_TOKEN`, etc.) are present in the environment.
- Vercel CLI is installed, but `vercel whoami` returned: `The specified token is not valid. Use vercel login to generate a new token.`
- No `gh`, Render, Railway, Netlify, or Fly CLIs are installed.

No live URL or repository URL is claimed in this submission. To deploy, complete the prerequisites below and update `README.md`, `TESTING_REPORT.md`, and `SUBMISSION_CHECKLIST.md` with the verified URLs.

## 2. Deployment Prerequisites

1. Initialize git and push to a hosting provider:
   ```bash
   git init
   git add .
   git commit -m "Prowider assessment submission"
   git branch -M main
   git remote add origin <your-repository-url>
   git push -u origin main
   ```
   **Before committing:** confirm `backend/.env`, `backend/.env.test`, `frontend/.env.local`, and any local backup files are ignored and staged files contain no secrets. Root `.gitignore` covers common cases; verify with `git status`.
2. Have a PostgreSQL database reachable from the backend host. Hosted Supabase is already migrated and seeded; confirm network access from the host.
3. Generate strong production secrets for `AUTH_SECRET` and `PAYMENT_WEBHOOK_SECRET` (32+ random bytes recommended).
4. Configure a payment webhook sender (or use admin test tools) with the production webhook URL and secret.

## 3. Recommended Topology

### Option A: Vercel frontend + Vercel backend (two projects)

Deploy two Vercel projects from the same repository, each with its own root directory.

#### Backend project (`backend/`)

- Framework preset: Next.js.
- Build command: `npm run build` (runs `sync-database.mjs`, `prisma generate`, `next build`).
- Start command: default (`next start -p 4000` from package.json) - Vercel adapts Next.js API routes.
- Environment variables:
  - `DATABASE_URL` - for serverless, the Supabase transaction pooler is commonly recommended:
    `postgresql://postgres.<project-ref>:<password>@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1&pool_timeout=30&sslmode=require`
  - `DIRECT_URL` - Supabase session pooler on `5432` (used by Prisma Migrate in build/CI).
  - `AUTH_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PROVIDER_EMAIL`, `PROVIDER_PASSWORD` (seed variables are only needed if running seed; do not expose them to the client).
  - `NEXT_PUBLIC_APP_URL` - public frontend URL.
- Prisma Migrate is not run automatically by `npm run build` (build runs sync + generate + next build). Run `npm run prisma:deploy` explicitly against the target DB (from CI or locally with production `DATABASE_URL`/`DIRECT_URL`) after backup. Do not run `prisma migrate reset` against hosted data.
- Note: the code has been verified locally with the session pooler (`5432`, `connection_limit=5`). Serverless platforms may require the transaction pooler (`6543`, `pgbouncer=true`, `connection_limit=1`); this combination has **not** been load-tested in this environment.

#### Frontend project (`frontend/`)

- Framework preset: Next.js.
- Environment variables:
  - `BACKEND_URL` = backend project URL (for example `https://prowider-api.vercel.app`).
  - `NEXT_PUBLIC_API_BASE_URL` = empty (same-origin rewrite).
- `next.config.ts` rewrites `/api/:path*` to `${BACKEND_URL}/api/:path*`, so browser calls remain same-origin and the `prowider_session` cookie is set on the frontend domain through the proxy.
- Verify `x-forwarded-proto` reaches the backend as `https` so cookie `Secure` is set.

### Option B: Vercel frontend + persistent Node backend host (Render/Railway/VPS)

- Build backend with `npm run build`, run `npm start` (`next start -p 4000`).
- Set backend env as in Option A; session pooler `5432` with `connection_limit=5` is the configuration exercised locally.
- Ensure the host supports long-lived HTTP responses for SSE and disables response buffering/timeouts below 15 seconds.
- Set frontend `BACKEND_URL` to backend URL.

### Option C: Same host / reverse proxy

- Run backend on `4000` and frontend on `3000` behind Nginx/Caddy.
- Proxy `/api/*` from the public frontend origin to backend `4000` (preserving `Cookie`, `Set-Cookie`, `x-forwarded-proto`, and streaming headers).
- For SSE, disable proxy buffering (`proxy_buffering off`) and extend read timeouts.

## 4. Required Environment Variables (Production)

| Variable | Scope | Required | Notes |
| :--- | :--- | :---: | :--- |
| `DATABASE_URL` | Backend runtime | Yes | PostgreSQL URL, SSL required for Supabase |
| `DIRECT_URL` | Migrations / Prisma CLI | Yes | Session pooler or direct DB URL |
| `AUTH_SECRET` | Backend | Yes | >= 16 chars; strong random |
| `PAYMENT_WEBHOOK_SECRET` | Backend | Yes | >= 16 chars; must match gateway |
| `ADMIN_EMAIL` | Seed only | For seed | Admin account login |
| `ADMIN_PASSWORD` | Seed only | For seed | >= 8 chars |
| `PROVIDER_EMAIL` | Seed only | Optional | Provider viewer login |
| `PROVIDER_PASSWORD` | Seed only | Optional with email | Provider viewer password |
| `NEXT_PUBLIC_APP_URL` | Backend/docs | Recommended | Public frontend URL |
| `BACKEND_URL` | Frontend server | Yes | Backend base URL for rewrite |
| `NEXT_PUBLIC_API_BASE_URL` | Frontend build | Optional | Leave empty for same-origin |

Never expose database URLs, auth secret, webhook secret, or admin/provider passwords to browser bundles. Only `NEXT_PUBLIC_*` variables are inlined into client code.

## 5. Database Deployment Steps

1. Back up hosted data first (`pg_dump -Fc`, stored outside repository).
2. Run migrations:
   ```bash
   cd backend
   npm run prisma:deploy
   ```
3. Run idempotent seed only if required; it does not overwrite existing user passwords or provider state:
   ```bash
   npm run prisma:seed
   ```
4. Verify:
   ```sql
   select migration_name, finished_at from _prisma_migrations order by started_at;
   select count(*) from providers;
   select count(*) from provider_quotas where allocated_count > quota_limit;
   ```
   Last query must return `0`.

## 6. Webhook Configuration

- Gateway callback URL: `https://<backend-or-frontend-proxy-host>/api/webhook/payment-success`.
- Signature header: `x-webhook-signature` with HMAC SHA-256 hex of the exact raw body using `PAYMENT_WEBHOOK_SECRET`. `sha256=<hex>` prefix is accepted.
- Test with admin **Assessment Test Tools** after deployment: Payment Success, Duplicate Webhook, Payment Failed, Invalid Signature.
- First test should confirm invalid signature returns `401` and is recorded as rejected.

## 7. Post-Deployment Verification Checklist

- [ ] `GET https://<backend>/api/services` returns services.
- [ ] Frontend loads landing, login, and enquiry pages over HTTPS.
- [ ] Login sets `prowider_session` cookie with `Secure`, `HttpOnly`, `SameSite=Lax`.
- [ ] Unauthenticated dashboard API returns `401`; provider session cannot call admin test route (`403`).
- [ ] Dashboard loads 8 providers and current quota data.
- [ ] Public enquiry submission allocates three providers; duplicate returns `409`.
- [ ] SSE connects through the deployed frontend proxy and updates dashboard/status badge.
- [ ] Admin test tools: 10 and 20 simultaneous leads respect quota behavior.
- [ ] Invalid signature `401`, duplicate webhook idempotent, failed renewal preserves active subscription/quota.
- [ ] No secrets appear in built frontend JS or browser network responses.

## 8. Scaling and Operational Notes

- **SSE is in-process.** Multi-instance backend deployments require Redis Pub/Sub or PostgreSQL `LISTEN/NOTIFY` for event distribution and replay. Until then, run a single backend instance or accept that clients connected to other instances will miss live events (they still refresh on reconnect/open).
- **Advisory lock throughput:** allocation is globally serialized; fine for assessment/demo scale.
- **No scheduled workers:** pending allocations and failed notifications are retried manually through admin actions.
- **No rate limiting:** put the public enquiry endpoint behind platform rate limiting/WAF for public production use.
- **Logging:** stdout/stderr only; add centralized logging/alerts for production.

## 9. Deployment History

| Date | Target | Result | Evidence |
| :--- | :--- | :--- | :--- |
| 2026-12-22 | Local production builds | Passed (see `TESTING_REPORT.md`) | Local commands |
| 2026-12-22 | Hosted Supabase DB | Migrated and verified | Migration records and row counts |
| 2026-12-22 | Vercel CLI | Not deployed | Invalid CLI token; no git remote; no deploy env vars configured |
