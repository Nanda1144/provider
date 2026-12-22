# Prowider submission report

Book My Packers Full Stack Developer Assessment

## 1. Setup instructions

Install Node.js 22, npm and PostgreSQL. From the repository root run the following commands.

```powershell
npm run setup
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
```

Configure the PostgreSQL connection URLs and required application values in `backend/.env`. Then run the migrations and seed the three services and eight providers.

```powershell
npm run db:generate
npm run db:migrate
npm run db:seed
```

Start the backend and frontend in separate terminals.

```powershell
npm run dev:backend
```

```powershell
npm run dev:frontend
```

Open http://localhost:3000. The public enquiry page is at `/request-service`. The seeded administrator can access `/dashboard` and `/test-tools`.

For deployment, follow [the Vercel guide](DEPLOYMENT_GUIDE.md). The repository uses separate frontend and backend applications and a PostgreSQL database.

## 2. Allocation algorithm

The backend validates the enquiry and saves it with a pending status. It identifies the service rule and checks each mandatory provider for activity, service membership and remaining monthly quota.

| Service | Mandatory | Rotating pool | Picks from pool |
| --- | --- | --- | --- |
| Service 1 | Provider 1 | Providers 2, 3, 4 | 2 |
| Service 2 | Provider 5 | Providers 6, 7, 8 | 2 |
| Service 3 | Providers 1, 4 | Providers 2, 3, 5, 6, 7, 8 | 1 |

The engine starts at the stored cursor for the service, skips ineligible providers and advances through the pool until it has three distinct providers. It saves the next cursor after a successful allocation. The cursor is stored in PostgreSQL and survives restarts.

If a mandatory provider is unavailable or the pool cannot fill the remaining slots, the lead remains pending with a reason. An administrator can retry it later.

## 3. Concurrency handling

Allocation runs inside a PostgreSQL transaction. A transaction-level advisory lock coordinates allocation decisions across backend instances. The transaction also locks relevant quota rows and the service rotation row.

Quota increments are conditional on available capacity. Assignments, quota changes, the rotation cursor and the distributed status commit together. A failed transaction rolls back these changes. Unique constraints cover mobile plus service and lead plus provider.

For example, when two requests compete for a mandatory provider's final slot, the first transaction reserves it. The second checks the committed quota after acquiring the lock and records a pending allocation if the provider has no capacity.

The initial enquiry is saved before allocation. This preserves the enquiry for recovery if allocation fails. A bounded retry handles certain transaction conflicts.

## 4. Webhook idempotency

A subscription request creates or reuses a pending payment. A callback identifies the payment and carries a unique event ID.

The payment transaction inserts the event into the webhook history, whose event ID is unique. A repeated event is recognized and does not apply the payment update again. The transaction also checks the payment's current status, so a second success event with a different event ID cannot reset the quota again for an already successful payment.

A successful payment activates the subscription and resets the current monthly quota ledger to 10 available leads. A failed payment is recorded without resetting quota. Payment status, subscription changes, event history and quota changes are committed together.

## 5. Verification and limitations

Both applications passed TypeScript checks in the latest local run. Both Next.js production builds passed. The backend build used the existing Prisma client because Windows blocked replacing the generated engine. Integration tests were not rerun because their command resets the configured test database.

Payment processing and notification delivery are simulated. Production dashboard updates use polling. A public deployment URL and repository URL must be verified before submission.

Further details are in [the testing report](TESTING_REPORT.md), [feature verification](FEATURE_VERIFICATION.md) and [known limitations](KNOWN_LIMITATIONS.md).
