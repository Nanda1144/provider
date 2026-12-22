# Webhook Security and Payment Lifecycle

## 1. Endpoint

`POST /api/webhook/payment-success`

- Accepts raw JSON body from a payment gateway or the admin test tools.
- Requires header `x-webhook-signature`.
- Does not require a session cookie; authenticity is established by HMAC signature.
- Implemented in `backend/app/api/webhook/payment-success/route.ts` and `backend/lib/services/payment.service.ts`.

## 2. HMAC SHA-256 Verification

- Secret: `PAYMENT_WEBHOOK_SECRET` environment variable, minimum 16 characters. Missing/short secret fails closed at signing/verification time.
- Signature input: the **exact raw request body string**, before JSON parsing.
- Expected digest: `HMAC-SHA256(secret, rawBody)` encoded as lowercase hex.
- Accepted header forms: `<hex>` or `sha256=<hex>` (prefix removed case-insensitively).
- Comparison: `crypto.timingSafeEqual` after length check, preventing timing leaks.

### Verification order

Signature verification now happens **before trusting or validating payload fields**:

1. Compute expected HMAC and compare with header.
2. Attempt a best-effort JSON parse only for logging/rejection context.
3. If signature is invalid:
   - insert `webhook_events` with `signatureValid = false`, `processingStatus = REJECTED`, `eventType = payment.unknown`, and either the parsed payload or `{ rawPreview: <first 500 chars> }`;
   - insert `WEBHOOK_REJECTION` audit log with event id (or `unparsed`) and reference if available;
   - return `401 INVALID_SIGNATURE`.
4. Only validly signed requests proceed to payload validation (`400` for `INVALID_JSON`, `MISSING_FIELDS`, `INVALID_STATUS`).

This ensures unsigned or forged requests always receive `401`, regardless of payload validity.

## 3. Payload Contract

```json
{
  "eventId": "evt_001",
  "paymentReference": "PAY-...",
  "status": "succeeded"
}
```

| Field | Required | Notes |
| :--- | :--- | :--- |
| `eventId` | Yes | Unique idempotency key; stored in `webhook_events.event_id` |
| `paymentReference` or `transactionReference` | Yes | Matches `payments.transaction_reference` |
| `status` or `eventType` | Yes | Contains `succeeded`/`success` or `failed`/`fail` (case-insensitive) |
| `reason` | No | Stored in failed-payment audit log details |

Non-object JSON (array, null, primitive) is treated as invalid JSON payload after signature verification.

## 4. Idempotency and Replay Protection

- `webhook_events.event_id` has a unique constraint.
- Inside the transaction, the event is inserted with `createMany({ skipDuplicates: true })`.
- If `inserted.count === 0`, the endpoint returns HTTP `200` with:
  ```json
  {
    "processed": false,
    "duplicate": true,
    "paymentStatus": "SUCCESS",
    "providerName": "Provider 1",
    "message": "Duplicate webhook event evt_001 ignored idempotently."
  }
  ```
- The payment row is also locked `FOR UPDATE` and checked for its current status:
  - A new event for an already `SUCCESS` payment is recorded as `DUPLICATE` and ignored.
  - A failure event for a `SUCCESS` payment is recorded as `DUPLICATE` (late failure) and cannot downgrade the payment/subscription.
  - A second failure event for a `FAILED` payment is recorded as `DUPLICATE`.
  - A success event for an already `FAILED` payment is recorded as `DUPLICATE` (late success) and cannot activate the subscription or reset quota; a new subscription request is required.

Side effects (quota reset, subscription activation/expiry, audit entry) run only once. Duplicate/late/failed responses omit `monthlyQuota` and `leadsReceived`; only a processed success includes them.

## 5. Success Processing

Within a single transaction under the `prowider:allocation` advisory lock:

1. Mark payment `SUCCESS`.
2. Expire other `ACTIVE` subscriptions for the provider (`status = EXPIRED`).
3. Update the request subscription: `status = ACTIVE`, `startDate = now`, `endDate = now + 1 UTC month`, `quota = 10`.
4. Update provider: `subscriptionStatus = ACTIVE`, `isActive = true`, `monthlyQuota = 10`.
5. Upsert current UTC month quota row: `allocatedCount = 0`, `quotaLimit = 10`.
6. Mark webhook event `PROCESSED` with `processedAt`.
7. Write `PAYMENT_CONFIRMATION` audit log.

After commit, broadcast SSE events:
- `PAYMENT_SUCCEEDED` with payment id and provider id.
- `SUBSCRIPTION_ACTIVATED` with provider id.

## 6. Failure Processing

Within the transaction:

1. If payment is already `SUCCESS` or `FAILED`, record event as `DUPLICATE` and return without changes.
2. Mark payment `FAILED`.
3. Mark the request subscription `FAILED`.
4. Check for another `ACTIVE` subscription for the provider:
   - If one exists (for example a failed renewal while current subscription is active), set provider `subscriptionStatus = ACTIVE` and leave `isActive` unchanged.
   - Otherwise set provider `subscriptionStatus = FAILED`, `isActive = false`.
5. Mark event `PROCESSED`, write `PAYMENT_FAILED` audit log.
6. Quota is never changed on failure.

After commit, broadcast `PAYMENT_FAILED`.

## 7. Admin Test Endpoints

| Route | What it does |
| :--- | :--- |
| `POST /api/test/payment-success` | Finds latest pending payment for provider (default `PROV-001`) or creates a new subscription request, signs a success payload, and calls the same `processPaymentWebhook` |
| `POST /api/test/payment-failed` | Same flow with `status: "failed"` and simulated reason (default `PROV-002`) |
| `POST /api/test/duplicate-webhook` | Replays the latest processed success event id and reports `duplicateIgnored: true` |
| `POST /api/test/invalid-signature` | Sends a forged signature to the real verification path and reports HTTP `401` and `rejectedInvalidSignature: true` |

All are admin-only; non-admin sessions receive `403`.

## 8. Security Properties and Limitations

Properties:
- Raw-body HMAC prevents payload tampering.
- Timing-safe digest comparison.
- Rejection recorded before returning `401`.
- Unique event id prevents replay side effects.
- Payment row lock prevents racing state transitions.
- Failed renewal and seeded active-plan attempts preserve the existing active provider and quota.
- Late success events for failed payments are ignored; a fresh request is required.
- No webhook secret or session token is exposed to the frontend.

Limitations:
- No timestamp/nonce freshness window is enforced; idempotency relies on unique `eventId`. A replay with a *new* event id for the same already-successful payment is still neutralized by payment status check, and for failed payments by status check (late success ignored).
- Failed-payment branch can deactivate a provider only when it has no other active subscription and no existing `ACTIVE` plan; seeded initial active plans and renewals are preserved. See `KNOWN_LIMITATIONS.md`.
- Webhook event insert failure is best-effort for rejection records (`.catch(() => {})`) so that an invalid request still returns `401`.
