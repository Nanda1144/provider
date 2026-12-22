# Vercel deployment guide

## Deployment layout

Create two Vercel projects from the same repository. The root `vercel.json` records the repository-level configuration. Each app also has its own `vercel.json` with its Next.js install and build commands. Select `backend` and `frontend` as the respective Vercel Root Directory settings. The backend hosts the API and the frontend hosts the user interface. PostgreSQL hosts all persistent application data.

Vercel supports separate root directories for projects in a monorepo. The backend build also reads the canonical `database/prisma` directory outside its root.

## 1. Prepare PostgreSQL

Create or select a PostgreSQL database for the demo. Obtain the runtime and migration connection URLs from your database host. Use a database dedicated to this application.

From the repository root, configure `backend/.env` with the target database URLs and the application values shown in `backend/.env.example`. Apply migrations and seed the initial catalogue from a trusted local environment.

```powershell
npm run db:generate
npm run db:migrate
npm run db:seed
```

For an existing production database, use `npm --prefix backend run prisma:deploy` for pending migrations. Review the target and take a backup before applying changes. The seed updates the catalogue and provider activation settings, so run it deliberately.

## 2. Deploy the backend

Import the repository into Vercel and create a project with these settings.

| Setting | Value |
| --- | --- |
| Root Directory | `backend` |
| Framework | Next.js |
| Node.js | 22.x |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | Default |

Enable **Include source files outside of the Root Directory in the Build Step** so the build can read `database/prisma`.

Set the backend environment variables in the Vercel project settings.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Runtime PostgreSQL connection |
| `DIRECT_URL` | Migration connection |
| `AUTH_SECRET` | Application session configuration |
| `PAYMENT_WEBHOOK_SECRET` | Payment simulation configuration |
| `NEXT_PUBLIC_APP_URL` | Public frontend URL when available |

Seed account variables are needed when running the seed locally. The build generates the Prisma client and compiles the application. It does not migrate or seed the database.

Deploy and record the backend project URL.

## 3. Deploy the frontend

Import the repository again as a second Vercel project.

| Setting | Value |
| --- | --- |
| Root Directory | `frontend` |
| Framework | Next.js |
| Node.js | 22.x |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | Default |

Set `BACKEND_URL` to the deployed backend origin, such as `https://your-api.vercel.app`. Leave `NEXT_PUBLIC_API_BASE_URL` empty. The frontend rewrites its API requests to the backend. Deploy the frontend after the backend URL is available.

Set the backend's `NEXT_PUBLIC_APP_URL` to the frontend URL and redeploy the backend if needed.

## 4. Verify the demo

1. Open the frontend URL and submit an enquiry at `/request-service`.
2. Open `/dashboard` with the seeded administrator account.
3. Submit another enquiry in a second tab and confirm that the dashboard refreshes.
4. Check provider assignments, remaining quota and pending allocations.
5. Use `/test-tools` to exercise the assignment simulations.
6. Record the verified frontend and repository URLs in the README and submission checklist.

Production dashboard updates use five-second polling of persisted data. The development SSE broadcaster is process-local and cannot provide cross-instance updates on Vercel.

## References

- [Vercel monorepo projects](https://vercel.com/docs/monorepos)
- [Vercel build and root directory settings](https://vercel.com/docs/builds/configure-a-build)
- [Vercel function duration limits](https://vercel.com/docs/functions/limitations)
