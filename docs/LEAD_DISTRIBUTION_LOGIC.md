# Lead Distribution Logic

## 1. Purpose

Every customer enquiry must be delivered to **exactly three eligible providers**, with no partial allocation and no silent substitution for unavailable mandatory providers. The engine lives in `backend/lib/services/distribution.service.ts` and is invoked by:

- `createAndDistributeLead` in `lead.service.ts` for new enquiries and test lead generation.
- `POST /api/allocations/:id/retry` for recovering pending leads.
- `distributeLeadById` directly in integration tests.

## 2. Allocation Rules

Rules are keyed by stable service names in `ALLOCATION_RULES`:

| Service | Mandatory codes | Pool (scan order) | Required from pool |
| :--- | :--- | :--- | :--- |
| `Service 1` | `PROV-001` | `PROV-002`, `PROV-003`, `PROV-004` | 2 |
| `Service 2` | `PROV-005` | `PROV-006`, `PROV-007`, `PROV-008` | 2 |
| `Service 3` | `PROV-001`, `PROV-004` | `PROV-002`, `PROV-003`, `PROV-005`, `PROV-006`, `PROV-007`, `PROV-008` | 1 |

For Service 3, the mandatory providers are excluded from the pool candidates if encountered, so one additional distinct provider is chosen from the remaining pool.

## 3. Eligibility Criteria

A provider is eligible only when all of the following hold:

1. The provider record exists for the candidate code.
2. `providers.is_active = true`.
3. The provider covers the lead's service (`provider_services` contains the pair).
4. A current UTC month quota row exists (`provider_quotas` for `provider_id`, `month`, `year`).
5. `allocated_count < quota_limit`.

The quota row is created with `quota_limit = provider.monthly_quota` if it does not exist before eligibility is evaluated.

## 4. Step-by-Step Algorithm

`distributeLeadById(leadId, options)`:

1. Load lead and service; resolve rule. Missing lead returns `404`; missing rule returns `500 ALLOCATION_RULE_MISSING`.
2. Start a Prisma transaction (Read Committed) with bounded retry for retryable transaction errors.
3. Acquire transaction-scoped advisory lock: `pg_advisory_xact_lock(hashtext('prowider:allocation'))`.
4. Reload the lead inside the transaction.
   - If already `DISTRIBUTED`, resolve any open pending row and return existing assignments (idempotent retry).
5. Load candidate providers with service coverage.
6. Ensure quota rows exist for candidates (UTC month, `skipDuplicates`) and lock candidate quota rows in deterministic provider id order using `FOR UPDATE`.
7. Re-read quotas into a map for eligibility checks.
8. **Mandatory checks:** for each mandatory code, evaluate eligibility. On the first failure, mark the lead pending (no quota or assignment is committed).
9. **Pool rotation:**
   - Ensure an `allocation_rotations` row for the service and lock it `FOR UPDATE`.
   - Start at `rotation_position % pool.length`.
   - Scan at most one full pool cycle, advancing the cursor for every inspected entry, skipping mandatory duplicates and ineligible providers, until `requiredFromPool` providers are selected.
   - Compute the next cursor as `cursor % pool.length`.
10. If fewer than 3 providers were selected or the pool quota was not met, mark pending with an "insufficient eligible providers" reason.
11. **Reserve quota:** sort selected providers by id, then for each run an atomic conditional update:
    `SET allocated_count = allocated_count + 1 WHERE ... AND allocated_count < quota_limit`.
    If any update affects 0 rows, throw a retryable transaction error so the whole transaction rolls back and retries.
12. **Persist rotation:** update `rotation_position` and `last_selected_provider_id` only after successful quota reservation.
13. **Assignments:** insert exactly three `lead_assignments` rows (`status = ASSIGNED`). Unique `(lead_id, provider_id)` is the final duplicate guard.
14. **Notifications:** create one notification per assignment. Normally all are `SENT`. When `simulateNotificationFailure` is set (test tools), the first selected provider's notification is persisted as `FAILED` with `"Simulated SMTP delivery timeout"`; the other two are `SENT`.
15. **Lead update:** set `status = DISTRIBUTED`, clear `failure_reason` and `missing_mandatory_provider`.
16. **Recovery close:** update any `PENDING` pending allocation for the lead to `RESOLVED` with `resolved_at` and increment `attempts`.
17. Insert `LEAD_ALLOCATION` audit log with service, provider codes/ids/names, and new rotation position.
18. After commit, broadcast `LEAD_DISTRIBUTED` and `PROVIDER_QUOTA_CHANGED` SSE events. For pending outcomes, broadcast `ALLOCATION_PENDING`.

## 5. Pending Allocation Behavior

`markPending` runs inside the same transaction:

- Upserts `pending_allocations` by unique `lead_id`:
  - update: new `reason`, `status = PENDING`, `attempts + 1`, `last_attempt_at = now`, `resolved_at = null`;
  - create: `attempts = 1`, `last_attempt_at = now`.
- Updates lead: `status = PENDING`, `failure_reason`, `missing_mandatory_provider`.
- Inserts `ALLOCATION_FAILURE` audit log.
- Returns `PENDING` with zero assigned providers.

Because tentative work is only committed after all checks succeed, no partial quotas or assignments are left behind. The unique quota constraint and conditional update also prevent over-allocation.

### Failure reason examples

- `Mandatory provider Provider 1 is inactive`
- `Mandatory provider Provider 1 has exhausted the monthly quota`
- `Mandatory provider Provider X does not offer Service 1`
- `Monthly quota record missing for mandatory provider ...`
- `Mandatory provider PROV-XXX not found`
- `Insufficient eligible providers for Service 1: needed 3 assignments, found 2 eligible provider(s)`

`missing_mandatory_provider` stores the provider display name for mandatory failures and `null` for pool-capacity failures.

## 6. Rotation Fairness

- State is `allocation_rotations.rotation_position` per service; `last_selected_provider_id` records the last selected provider for observability.
- Position is modulo pool length and only committed when allocation succeeds.
- Example Service 1 starting at position 0 with all providers eligible: first lead selects PROV-002 and PROV-003, cursor scans positions 0 and 1 and stops at 2; next lead starts at index 2 and wraps: selects PROV-004 and PROV-002; subsequent leads continue cycling.
- Ineligible providers are skipped but the scan advances, preventing the same eligible provider from being chosen repeatedly when capacity fluctuates.
- Concurrency serialization through the advisory lock plus row locks ensures two simultaneous leads observe the latest persisted cursor.

## 7. Duplicate Enquiry Protection

`lead.service.ts` creates the lead before distribution:

- `leads.lead_code` is generated as `LD-<last 5 digits of timestamp>-<4 hex uppercase>`.
- Insert is protected by unique `(mobile_number, service_id)`.
- Prisma `P2002` is mapped to `409 DUPLICATE_ENQUIRY` with a message noting that different services are permitted.
- Same mobile + different service succeeds and is allocated independently.

## 8. Recovery Path

1. Failure creates `PENDING` lead and `pending_allocations` row.
2. Admin restores capacity by reactivating a provider or processing a successful subscription payment (quota reset to 10).
3. Admin calls `POST /api/allocations/:id/retry` with either pending allocation id or lead id.
4. Engine repeats the full transaction.
5. On success, lead becomes `DISTRIBUTED`, pending row becomes `RESOLVED`, and exactly three assignments exist with quota incremented once.
6. On continued failure, API returns `422 ALLOCATION_PENDING` and `attempts` increments.

## 9. Test Coverage

`backend/tests/integration.test.ts` verifies:

- Service 1/2/3 mandatory providers and three distinct assignments.
- Deterministic Feature 2 fairness: 6 Service 1 leads give each of `PROV-002/003/004` exactly 4 pool assignments and each pool pair twice; 3 Service 2 leads give each of `PROV-006/007/008` exactly 2 assignments; 6 Service 3 leads give each of the six pool providers exactly 1 assignment.
- Persisted rotation state: setting `allocation_rotations.rotation_position = 2` in the database makes the next Service 1 lead select `PROV-004` then `PROV-002` and persist the new position `1`, proving the DB cursor (not in-memory state) drives allocation across restarts.
- Duplicate mobile+service rejection and different-service acceptance.
- DB duplicate assignment guard.
- 12 simultaneous Service 1 leads against quota 10: exactly 10 allocated, 2 pending, no over-quota.
- 10 simultaneous mixed-service leads: all 10 allocated on fresh quota.
- 20 simultaneous mixed-service leads: 17 allocated and 3 pending because Service 1/Service 3 mandatory `PROV-001` reaches quota 10; pending rows exist and all ledgers remain within limit.
- Pending recovery after successful payment resets quota.
- Inactive mandatory provider blocks allocation; reactivation + retry resolves.
- Inactive pool provider is skipped without failing the lead.

## 10. Test Tools

- `POST /api/test/generate-lead` creates a synthetic lead with a random 10-digit mobile and optional service and notification failure simulation.
- `POST /api/test/generate-bulk` dispatches `count` (1-25) concurrent `createAndDistributeLead` promises with unique mobiles and mixed or fixed services, returning requested/allocated/pending counts and per-lead results.
- These routes are admin-only and intended for assessment/demo environments, not public production exposure.
