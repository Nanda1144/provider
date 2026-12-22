# Error Handling and Recovery

## 1. Error Handling Strategy

Prowider uses explicit domain errors, a consistent API envelope, transactional rollback, persisted recovery records, and user-visible states in the UI.

### Backend error flow

1. Route handler wraps logic in `try/catch` and delegates to `handleApiError(err)` from `backend/lib/errors/index.ts`.
2. `AppError` carries `message`, HTTP `status`, and machine-readable `code`.
3. `ZodError` returns `400 VALIDATION_ERROR` with the first field message.
4. Prisma `P2002` unique violation returns `409 CONFLICT` (unless handled earlier as `DUPLICATE_ENQUIRY`).
5. Unknown errors are logged server-side with `console.error` and return a generic `500 INTERNAL_ERROR`; stack traces and database details are not returned to clients.

Every error uses the shared envelope:

```json
{
  "success": false,
  "message": "Human-readable message",
  "error": "Human-readable message",
  "code": "ERROR_CODE",
  "data": null
}
```

### Domain error codes

| Code | HTTP | Where |
| :--- | :--- | :--- |
| `VALIDATION_ERROR` | 400 | Zod parsing, provider PATCH boolean check |
| `INVALID_SERVICE` | 400 | Lead service missing or inactive |
| `INVALID_CREDENTIALS` | 401 | Login failure |
| `ACCOUNT_INACTIVE` | 403 | Login for inactive account |
| `UNAUTHORIZED` | 401 | Missing/expired/tampered session, inactive user |
| `FORBIDDEN` | 403 | Role lacks admin/provider permission |
| `NOT_FOUND` | 404 | Missing lead, provider, payment, service |
| `DUPLICATE_ENQUIRY` | 409 | Duplicate mobile + service |
| `ALLOCATION_PENDING` | 422 | Retry still cannot allocate three providers |
| `ALLOCATION_RULE_MISSING` | 500 | No rule configured for a service |
| `INVALID_SIGNATURE` | 401 | Webhook HMAC mismatch |
| `INVALID_JSON` | 400 | Signed webhook body is not valid JSON object |
| `MISSING_FIELDS` | 400 | Signed webhook missing event id/reference |
| `INVALID_STATUS` | 400 | Signed webhook has unsupported status |
| `INTERNAL_ERROR` | 500 | Unhandled error |

## 2. Transactional Rollback

### Distribution

All checks, quota reservations, rotation updates, assignments, notifications, lead status updates, and pending-allocation updates run in one Prisma transaction. Any thrown error rolls back tentative writes.

- Mandatory provider failure or insufficient pool is handled **inside** the transaction by calling `markPending` and returning a normal pending result; no quota increments or assignments were written.
- Conditional quota update returning 0 rows throws `RetryableTransactionError`, rolling back the transaction for retry.
- Unique violations or CHECK violations abort the transaction and surface through error mapping.
- SSE events are broadcast only after the transaction commits.

### Payment webhook

Payment status, subscription status, quota reset, webhook event processing status, and audit log are updated in one transaction under the allocation advisory lock. Duplicate events return early without changes; unexpected errors roll back all writes.

## 3. Lead Allocation Recovery

| Scenario | Persisted state | Recovery action |
| :--- | :--- | :--- |
| Mandatory provider inactive | Lead `PENDING`, pending row with reason, missing provider name | Reactivate provider, then admin retry |
| Mandatory provider quota exhausted | Lead `PENDING`, pending row reason "exhausted the monthly quota" | Successful subscription payment resets quota, then admin retry |
| Fewer than 3 eligible providers | Lead `PENDING`, pending row "Insufficient eligible providers..." | Restore provider availability/capacity, then retry |
| Unexpected allocation error after lead creation | Lead `PENDING`, pending row with error message; API returns `500` | Inspect infrastructure, then admin retry |
| Retry still blocked | `attempts` increments, pending row remains `PENDING`, API `422 ALLOCATION_PENDING` | Restore capacity and retry again |
| Retry succeeds | Lead `DISTRIBUTED`, pending row `RESOLVED` with `resolved_at`, `attempts` incremented, exactly 3 assignments | None |

`pending_allocations.lead_id` is unique, so retries update one recovery row rather than creating duplicates.

## 4. Notification Recovery

- Notifications are created inside the allocation transaction: `SENT` by default, or one `FAILED` when the test tool simulates an SMTP timeout.
- `dispatchNotification(id)`:
  - Unknown id -> `404`.
  - Already `SENT` -> return unchanged, no `retryCount` increment.
  - `PENDING`/`FAILED` -> simulated dispatch marks `SENT`, clears failure reason, increments `retryCount`, updates `lastAttemptAt`.
- Retries never recreate `LeadAssignment` rows and never consume quota.
- SSE `NOTIFICATION_UPDATED` / `NOTIFICATION_FAILED` events notify open dashboards.

## 5. Payment Failure and Recovery

| Event | Result |
| :--- | :--- |
| Invalid signature | `401`, rejected event row, `WEBHOOK_REJECTION` audit log |
| Unknown payment reference | `404 NOT_FOUND`, no state change |
| Valid failure for pending payment | Payment `FAILED`, attempt subscription `FAILED`; provider stays active if another active subscription exists |
| Failure after payment already `SUCCESS` | `200`, `duplicate: true`, event marked `DUPLICATE`; no downgrade |
| Exact duplicate event id | `200`, `duplicate: true`; no repeated reset |
| Replayed success with a new event id on an already successful payment | `200`, `duplicate: true`, new event row marked `DUPLICATE`; no repeated reset |

## 6. Frontend Error Handling

- `lib/api-client.ts` normalizes failures into `ApiError` with `message`, `status`, and `code`; it does not swallow network errors.
- Enquiry form shows inline client validation errors and a red server alert for submission failures; success state distinguishes `allocated` vs pending.
- Login shows credential errors inline.
- Dashboard shows `ErrorState` with retry when `/api/dashboard` fails; loading skeletons during fetches.
- Lead filters/pagination surface errors through `ErrorState`/empty states.
- Subscription requests and admin actions (retry allocation, retry notification, subscribe, provider toggle) catch errors and show toast notifications with the API message.
- `useAuth` redirects unauthenticated users to `/login` and provider users away from admin-only routes (`/unauthorized`).
- `useRealtime` reconnects with exponential backoff and leaves SSE disconnected status visible in header; data refresh occurs on reconnect and on every business event.

## 7. Observability and Audit Trail

- `audit_logs` records lead submission, allocation success/failure, webhook rejection, payment failure/confirmation, and provider activation changes.
- `webhook_events` records every valid/invalid webhook attempt with payload, signature validity, processing status, and processed timestamp.
- `pending_allocations` provides an operational queue for failed allocations.
- `notifications` retains failure reason, retry count, and last attempt timestamp.
- Backend logs unexpected errors to stdout/stderr via `console.error`; no external log aggregator is configured.

## 8. Known Gaps

- No centralized error tracking (Sentry or similar).
- No automatic scheduler/worker retries pending allocations or notifications; recovery is manual through admin endpoints/tools.
- No rate limiting on public endpoints; abuse protection depends on the hosting platform.
- Webhook failure handling deactivates a provider only when it has no existing active subscription or active plan; active renewals and seeded active plans are preserved, and late success for a failed payment is ignored. See `KNOWN_LIMITATIONS.md`.
