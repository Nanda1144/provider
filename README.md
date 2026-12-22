# Prowider

Lead Generation and Automatic Distribution System
Book My Packers Full Stack Developer Assessment

Prowider accepts customer service enquiries and distributes each lead to three eligible providers. It demonstrates persistent rotation, monthly quota accounting, concurrent allocation, a provider dashboard and simulated subscription payments.

## Features

- Public enquiry form at `/request-service`
- Shared provider dashboard at `/dashboard` with lead search, service filtering and pagination
- PostgreSQL persistence through Prisma
- Duplicate enquiry prevention by mobile number and service
- Monthly quota tracking, persistent provider rotation and pending allocation recovery
- Subscription and payment callback simulation
- Notification failure records and manual retry
- Administrator testing panel at `/test-tools`
- Automatic dashboard refresh through SSE in development and polling in production

## Technology

| Layer | Technology |
| --- | --- |
| Frontend | Next.js, React, TypeScript, Tailwind CSS |
| Backend | Next.js Route Handlers, TypeScript, Zod |
| Database | PostgreSQL, Prisma |
| Updates | SSE locally, five-second polling in production |
| Tests | Node.js integration tests with a disposable PostgreSQL database |
| Hosting | One Vercel project with two services and a PostgreSQL host |

## Architecture

```mermaid
flowchart LR
  C[Customer] --> F[Next.js frontend]
  F --> A[Next.js backend]
  A --> D[(PostgreSQL)]
  A --> E[Allocation engine]
  E --> D
  P[Payment simulation] --> A
  F --> V[Provider dashboard]
  V -->|Refresh persisted data| A
```

## Local setup

Prerequisites are Node.js 22, npm and PostgreSQL.

From the repository root, install dependencies.

```powershell
npm run setup
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
```

Edit `backend/.env` with the connection URLs for your PostgreSQL database and the values required by the example. Set the seed account details. Keep environment files out of version control. The frontend defaults to the local backend on port 4000.

```powershell
npm run db:generate
npm run db:migrate
npm run db:seed
```

Start each application in a separate terminal.

```powershell
npm run dev:backend
```

```powershell
npm run dev:frontend
```

Open http://localhost:3000. Use the seeded administrator account to access the dashboard and testing panel. The backend runs at http://localhost:4000.

## Allocation rules

| Service | Mandatory providers | Rotating pool | Additional picks |
| --- | --- | --- | --- |
| Service 1 | 1 | 2, 3, 4 | 2 |
| Service 2 | 5 | 6, 7, 8 | 2 |
| Service 3 | 1, 4 | 2, 3, 5, 6, 7, 8 | 1 |

A provider must be active, offer the service and have available monthly capacity. When a mandatory provider or enough pool members are unavailable, the lead stays pending with a recorded reason.

## Reliability and payment processing

PostgreSQL transactions coordinate quota reservation, assignments and rotation updates. A transaction-level advisory lock serializes allocation decisions across application instances. Database uniqueness constraints prevent duplicate enquiries and duplicate assignments. Payment processing records unique event IDs and checks the payment status before applying a quota reset.

See [the submission report](docs/SUBMISSION_REPORT.md) for the allocation algorithm, concurrency handling and webhook idempotency.

## Verification

```powershell
npm run typecheck
npm run lint
npm run build
```

Integration tests require `backend/.env.test` pointing to a disposable database. The test command resets that database.

```powershell
Copy-Item backend/.env.test.example backend/.env.test
npm test
```

Configure the test database before running the last command. See [the testing report](docs/TESTING_REPORT.md) for recorded results and [the current verification notes](docs/FEATURE_VERIFICATION.md) for the latest local limitations.

## Vercel deployment

Deploy the repository as one Vercel project using the root `vercel.json`. The frontend calls the internal backend through the `BACKEND_URL` service binding. See the deployment guide for local development and deployment steps.

Follow [the Vercel deployment guide](docs/DEPLOYMENT_GUIDE.md) for settings and database setup.

| Deliverable | Location |
| --- | --- |
| Live demo | Pending deployment verification |
| Repository | Add the verified GitHub URL before submission |
| Setup and design report | [Submission report](docs/SUBMISSION_REPORT.md) |
| API reference | [API documentation](docs/API_DOCUMENTATION.md) |
| Database design | [Database architecture](docs/DATABASE_ARCHITECTURE.md) |
| Submission status | [Checklist](docs/SUBMISSION_CHECKLIST.md) |

## Limitations

Payments and notifications are simulated. Notification retries are manual. Production dashboard refresh uses polling because the local SSE broadcaster is held in process memory. See [known limitations](docs/KNOWN_LIMITATIONS.md) for details.
