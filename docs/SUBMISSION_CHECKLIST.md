# Submission checklist

## Deliverables

| Deliverable | Status | Location |
| --- | --- | --- |
| Source code | Present | `frontend/`, `backend/`, `database/` |
| Setup instructions | Complete | [README](../README.md) |
| Allocation, concurrency and payment report | Complete | [Submission report](SUBMISSION_REPORT.md) |
| API reference | Present | [API documentation](API_DOCUMENTATION.md) |
| Database design | Present | [Database architecture](DATABASE_ARCHITECTURE.md) |
| Deployment instructions | Prepared | [Vercel guide](DEPLOYMENT_GUIDE.md) |
| GitHub repository URL | Pending verification | Add the published repository URL |
| Live demo URL | Pending deployment | Add the verified frontend URL |
| Submission email | Draft | [Email draft](SUBMISSION_EMAIL.md) |

## Verification

- TypeScript checks passed for both applications.
- Both Next.js production builds passed. The backend build used the existing Prisma client after Windows blocked replacement of its generated engine.
- Database integration tests were not rerun in this session.
- Live deployment and browser verification remain pending.

See [feature verification](FEATURE_VERIFICATION.md) and [the historical testing report](TESTING_REPORT.md) for details.
