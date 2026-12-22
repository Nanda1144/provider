# Installation Guide

## 1. Prerequisites

- Windows, macOS, or Linux
- Node.js `>= 20` (verified with Node `v22.23.1`)
- npm `>= 10` (verified with npm `10.9.8`)
- PostgreSQL 15+ locally **or** a Supabase project
- Optional: `psql`/`pg_dump`/`pg_restore` for database administration and backups

## 2. Repository Layout

```text
assign 1n/
  backend/
  database/
  docs/
  frontend/
  README.md
```

`database/prisma/` is canonical. Do not edit `backend/prisma/`; it is regenerated from `database/prisma/` by `backend/scripts/sync-database.mjs`.

## 3. Environment Configuration

### Backend

Copy `backend/.env.example` to `backend/.env` and set values.

For hosted Supabase (IPv4 session pooler):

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

For local PostgreSQL (example):

```env
DATABASE_URL="postgresql://prowider:YOUR_PASSWORD@127.0.0.1:5432/prowider?schema=public"
DIRECT_URL="postgresql://prowider:YOUR_PASSWORD@127.0.0.1:5432/prowider?schema=public"
```

Required rules:
- `AUTH_SECRET` and `PAYMENT_WEBHOOK_SECRET`: at least 16 characters.
- `ADMIN_EMAIL` and `ADMIN_PASSWORD`: mandatory for seed; admin password at least 8 characters.
- `PROVIDER_EMAIL` / `PROVIDER_PASSWORD`: optional pair; when both set, the provider viewer account is seeded.
- `NEXT_PUBLIC_APP_URL`: frontend base URL used in docs/config context.

### Frontend

Copy `frontend/.env.example` to `frontend/.env.local`:

```env
BACKEND_URL="http://127.0.0.1:4000"
NEXT_PUBLIC_API_BASE_URL=""
```

- `BACKEND_URL` is used by the Next.js rewrite for `/api/:path*`.
- Empty `NEXT_PUBLIC_API_BASE_URL` keeps browser requests same-origin (`/api/...`).

### Test environment

Copy `backend/.env.test.example` to `backend/.env.test` and point it at a **disposable** local database, for example `prowider_test`:

```env
DATABASE_URL="postgresql://prowider:YOUR_PASSWORD@127.0.0.1:5432/prowider_test?schema=public"
DIRECT_URL="postgresql://prowider:YOUR_PASSWORD@127.0.0.1:5432/prowider_test?schema=public"
AUTH_SECRET="replace-with-random-test-secret"
ADMIN_EMAIL="admin@prowider.test"
ADMIN_PASSWORD="replace-with-test-admin-password"
PROVIDER_EMAIL="provider@prowider.test"
PROVIDER_PASSWORD="replace-with-test-provider-password"
PAYMENT_WEBHOOK_SECRET="replace-with-test-webhook-secret"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

`npm test` **resets** this database (`prisma migrate reset --force --skip-seed`). Never point `.env.test` at production or shared data.

## 4. Optional Local PostgreSQL Setup

Using PostgreSQL 18 binaries on Windows (adjust paths/credentials):

```powershell
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -U postgres -c "CREATE ROLE prowider LOGIN PASSWORD 'YOUR_PASSWORD';"
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -U postgres -c "CREATE DATABASE prowider OWNER prowider;"
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -U postgres -c "CREATE DATABASE prowider_test OWNER prowider;"
```

Alternatively use an existing PostgreSQL instance or Supabase.

## 5. Install Dependencies

```powershell
cd backend
npm install

cd ..\frontend
npm install
```

## 6. Generate Prisma Client, Migrate, and Seed

```powershell
cd ..\backend
npm run prisma:generate   # sync mirror + prisma generate
npm run prisma:deploy     # apply migrations using DIRECT_URL
npm run prisma:seed       # idempotent seed of services/providers/quotas/users
```

Note: `npm run build`, `npm test`, and `npm run prisma:*` automatically invoke `scripts/sync-database.mjs` first.

## 7. Run Locally

Use two terminals:

```powershell
# Terminal 1 - backend API on port 4000
cd backend
npm run dev
```

```powershell
# Terminal 2 - frontend on port 3000
cd frontend
npm run dev
```

Open `http://localhost:3000`.

- Public enquiry form: `http://localhost:3000/request-service`
- Login: `http://localhost:3000/login`
- Dashboard: `http://localhost:3000/dashboard` (redirects to login if unauthenticated)
- Admin test tools: `http://localhost:3000/test-tools`
- Backend direct health check: `GET http://localhost:4000/api/services` returns the service list.

Use the seeded credentials configured in `backend/.env` to log in. Do not use the placeholder values.

For production-like local runs:

```powershell
cd backend
npm run build
npm run start     # port 4000

cd ..\frontend
npm run build
npm run start     # port 3000
```

## 8. Verification Steps

```powershell
cd backend
npx tsc --noEmit
npm run lint
npm test
npm run build

cd ..\frontend
npx tsc --noEmit
npm run lint
npm run build
```

Expected:
- Backend tests: `10` passing on disposable `prowider_test` (includes initial setup, concurrent duplicate-enquiry checks, and deterministic Feature 2 distribution/rotation checks).
- All typechecks/lint/builds exit without errors.

Basic manual verification:
1. `GET http://localhost:4000/api/services` returns three services.
2. Login as admin at `/login`; dashboard loads with 8 providers and quota cards.
3. Submit an enquiry at `/request-service`; response shows 3 assigned providers (or pending reason if capacity is exhausted).
4. Open `/test-tools`; run invalid-signature and duplicate-webhook tests.
5. Confirm header shows `Live SSE` connected after opening dashboard.

## 9. Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `ENOTFOUND` or timeout to `db.<ref>.supabase.co` | Direct Supabase hostname is IPv6-only on some networks | Use session pooler host `aws-1-eu-west-1.pooler.supabase.com:5432` |
| Intermittent Prisma connection errors/timeouts with pooler | Transaction pooler/session behavior mismatch for long-running Next server | Use session pooler `5432` with `connection_limit=5&pool_timeout=30` |
| `EPERM ... query_engine-windows.dll.node` during Prisma generate | Backend dev server is holding the Prisma engine DLL | Stop the backend process before `prisma generate`/tests/build, or ignore if generate reuses existing client; retry after stopping server |
| `ADMIN_EMAIL`/`ADMIN_PASSWORD` seed failure | Missing required seed envs | Set values in `backend/.env`; admin password >= 8 chars |
| Login succeeds but dashboard calls 401 | Backend/frontend origin or cookie issue | Access via `http://localhost:3000` so rewrite keeps cookie same-origin; verify `BACKEND_URL` |
| Port already in use | Existing Next process | Stop process on port `3000`/`4000` or start with another port and update `BACKEND_URL` |
| `npm test` wipes data unexpectedly | `npm test` resets the database in `.env.test` | Confirm `.env.test` points only at `prowider_test`, never hosted/shared DB |
| Prisma migration says no `DIRECT_URL` | Missing env | Set both `DATABASE_URL` and `DIRECT_URL` in `backend/.env` |

## 10. Cleanup / Reset

- Reset disposable local test DB: `cd backend; npm test` (automatic reset, seed, and test).
- Reset local development DB: stop app, then run `npx prisma migrate reset` from `backend` with `.env` pointing at local development, or drop/recreate the DB and run `npm run prisma:deploy && npm run prisma:seed`.
- Do not reset hosted Supabase without a verified backup.
