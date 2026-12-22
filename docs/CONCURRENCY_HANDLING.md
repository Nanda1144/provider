# Concurrency Handling

## 1. Goals

- Never assign more than three providers to a lead.
- Never assign the same provider twice to one lead.
- Never exceed a provider's monthly quota (`10` by default).
- Keep round-robin rotation fair under simultaneous submissions.
- Keep payment webhook processing idempotent and serialized with quota resets.
- Keep failed operations recoverable without duplicating assignments or notifications.

## 2. Serialization Strategy

### Lead distribution transaction

`distribution.service.ts` wraps each allocation in `prisma.$transaction` at `ReadCommitted` with `maxWait: 15000`, `timeout: 30000`, and up to 6 retries for retryable transaction errors (`P2034`, `P2028`, PostgreSQL `40001`/`40P01`).

Inside the transaction:

1. **Global advisory lock:** `SELECT pg_advisory_xact_lock(hashtext('prowider:allocation'))`.
   - Serializes all allocation decisions and coordinates with payment-driven quota resets.
   - Automatically released when the transaction commits or rolls back.
2. **Quota row creation:** `provider_quotas.createMany({ skipDuplicates: true })` ensures current UTC month rows exist before locking.
3. **Row locks:** candidate quota rows are selected `FOR UPDATE` in deterministic provider id order to avoid deadlocks.
4. **Rotation lock:** `allocation_rotations` row for the service is locked `FOR UPDATE`.
5. **Conditional quota reservation:**
   ```sql
   UPDATE provider_quotas
   SET allocated_count = allocated_count + 1, updated_at = NOW()
   WHERE provider_id = $1 AND month = $2 AND year = $3
     AND allocated_count < quota_limit
   ```
   Affected rows must equal 1; otherwise a retryable error aborts and retries the transaction.
6. **Database CHECK guard:** `provider_quotas_within_limit_check` (`allocated_count <= quota_limit`) prevents over-allocation even outside application code.

### Payment webhook transaction

`payment.service.ts` uses the same `prowider:allocation` advisory lock before webhook event insertion and payment processing. This prevents a quota reset from racing an in-flight lead allocation.

- Webhook event idempotency is enforced by unique `webhook_events.event_id` and `createMany({ skipDuplicates: true })`.
- Payment row is locked `SELECT ... FROM payments WHERE id = $1 FOR UPDATE` before state changes.
- Duplicate event IDs return immediately without repeating side effects.
- A transaction timeout of `30000` ms applies.

## 3. Database-Level Guarantees

| Concern | Guarantee |
| :--- | :--- |
| Duplicate enquiry | Unique `(mobile_number, service_id)` on `leads` |
| Duplicate provider assignment | Unique `(lead_id, provider_id)` on `lead_assignments` |
| Quota ledger uniqueness | Unique `(provider_id, month, year)` on `provider_quotas` |
| Over-allocation | CHECK `allocated_count <= quota_limit` plus conditional UPDATE |
| Invalid quota periods | CHECK `month BETWEEN 1 AND 12`, `year BETWEEN 2000 AND 2100` |
| One rotation cursor | Unique `service_id` on `allocation_rotations` |
| One recovery row | Unique `lead_id` on `pending_allocations` |
| Webhook replay | Unique `event_id` on `webhook_events` |
| Duplicate notifications | Unique `(lead_assignment_id, provider_id)` on `notifications` |
| Historical integrity | Foreign keys use `ON DELETE RESTRICT` on historical tables |

## 4. Rotation Safety

- Rotation runs under the global advisory lock and a rotation row `FOR UPDATE` lock.
- The new cursor is written only after quota reservation and inside the same transaction.
- On rollback, neither the cursor nor quota increments persist.
- `rotation_position` is reduced modulo pool length before use and after scanning.

## 5. Failure Recovery Semantics

### Allocation blocked by capacity/inactive provider

- No partial assignment is committed.
- Lead becomes `PENDING`.
- `pending_allocations` is upserted and `attempts` incremented.
- API returns `201` with `distributionStatus: "pending_allocation"` for a new lead, or `422 ALLOCATION_PENDING` for an admin retry that is still blocked.
- Retrying after capacity is restored resolves the row without creating a duplicate recovery row.

### Unexpected allocation infrastructure error

`createAndDistributeLead` catches unexpected errors from `distributeLeadById`, creates/updates a `pending_allocations` row with the error message, leaves the lead `PENDING`, and rethrows so the API returns `500`. The lead remains recoverable.

### Notification delivery

- One notification row per assignment/provider.
- A failed notification can be retried.
- `dispatchNotification` returns `SENT` rows unchanged, so repeated admin retries do not resend or increment `retryCount`.
- Retry updates only the notification row; no new assignment or quota consumption occurs.

## 6. Transaction Retry Logic

```ts
if (isRetryableTxError(err) && attempt < 6) {
  // exponential-ish backoff: 60ms * attempt + random jitter 0..59ms
}
```

Retryable errors include custom quota reservation conflicts and Prisma/PostgreSQL serialization/deadlock/transaction-closed codes. `AppError` business failures (for example invalid lead) are not retried.

## 7. Verified Concurrency Scenarios

| Scenario | Setup | Observed result |
| :--- | :--- | :--- |
| 8 concurrent duplicate enquiries | Same mobile + Service 1 fired in parallel | 1 lead created with 3 assignments; 7 rejected `409 DUPLICATE_ENQUIRY`; same mobile + Service 2 succeeds |
| 12 concurrent Service 1 leads | All provider quotas reset to 0/10 | 10 allocated, 2 pending; `PROV-001` at exactly 10; no quota exceeded; pending rows persisted |
| 10 concurrent mixed-service leads | Quotas reset to 0/10 | All 10 allocated, 3 distinct providers each |
| 20 concurrent mixed-service leads | Quotas reset to 0/10 | 17 allocated, 3 pending (P1 mandatory quota cap); all quotas within limit; pending rows persisted |
| Duplicate DB write | Attempt 11th allocation via direct update | CHECK constraint rejected; row remained at 10 |
| Lead deletion with assignments | Direct delete of assigned lead | Rejected by `ON DELETE RESTRICT` FK |
| Duplicate webhook delivery | Replay same signed event | `200`, `duplicate: true`, no second reset |
| Concurrent notification retry | Retry failed then retry again | First `SENT` with `retryCount = 1`, second unchanged |

These scenarios are automated in `backend/tests/integration.test.ts` and run against disposable local `prowider_test`.

## 8. Known Concurrency Boundaries

- The allocation advisory lock serializes all lead allocation writes. At assessment scale this is simple and safe; very high throughput would require partitioning locks by service or introducing a queue.
- SSE registry/replay buffer is in-process; multi-instance deployments do not share broadcasts.
- Public `POST /api/leads` has no distributed rate limiter; see `KNOWN_LIMITATIONS.md`.
