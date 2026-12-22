# Vercel Services deployment

The repository is configured as one Vercel project with two Next.js services. PostgreSQL stores application data.

## Routing

- `frontend` receives all public paths, including `/api/*`.
- `backend` has no direct public rewrite. The frontend's Next.js API route forwards requests to it.
- The frontend declares a service binding to `backend`. Vercel supplies `BACKEND_URL` at runtime. Do not set that variable in Vercel project settings.

The browser continues to use same-origin `/api/*` paths. The backend retains its existing `/api/*` routes.

## Local development

Install dependencies from the repository root.

```powershell
npm run setup
```

Configure the backend's local environment file and PostgreSQL database as described in the README. For ordinary development, start both applications in separate terminals.

```powershell
npm run dev:backend
```

```powershell
npm run dev:frontend
```

The frontend defaults to the local backend on port 4000. Set `BACKEND_URL` in `frontend/.env.local` if using another local port.

To run both services through the Vercel CLI from the repository root, stop the separate development servers and run

```powershell
vercel dev --local
```

Local mode does not pull project environment variables from Vercel. Use the local backend environment file for the database and application configuration. The CLI injects the binding for the frontend.

## Deploy

1. Prepare the PostgreSQL database and apply the migrations and seed described in the README. Use a dedicated demo database.
2. Import the repository into Vercel with the repository root as the project root. The root `vercel.json` declares both services.
3. Configure the backend application environment variables in the Vercel project. Leave `BACKEND_URL` to the service binding.
4. Deploy the project and open its deployment URL.
5. Submit an enquiry and check the dashboard. Record the verified deployment URL in the submission materials.

The backend build uses the canonical `database/prisma` files when available. In an isolated Vercel service build it can use the committed `backend/prisma` mirror. Keep the mirror synchronized with `npm run db:sync` after schema changes.

## Configuration reference

- [Vercel Services](https://vercel.com/docs/services)
- [Service bindings](https://vercel.com/docs/services/bindings)
- [Service configuration](https://vercel.com/docs/services/config-reference)

Services are in beta. If the CLI rejects the documented service syntax, check the installed CLI version and use a current Vercel CLI release.
