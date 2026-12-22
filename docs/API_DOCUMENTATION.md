# API Documentation

## 1. Conventions

- **Base URL (direct backend):** `http://localhost:4000`
- **Base URL through frontend rewrite:** `http://localhost:3000/api/*` -> proxied to backend `/api/*`
- **Content type:** `application/json` except SSE (`text/event-stream`)
- **Authentication:** `prowider_session` HttpOnly cookie issued by `POST /api/auth/login`. Browser requests include it automatically via the same-origin frontend rewrite.

### Success envelope

```json
{
  "success": true,
  "data": { }
}
```

Some endpoints also include `message`:

```json
{
  "success": true,
  "message": "Notification delivered successfully",
  "data": { }
}
```

### Error envelope

```json
{
  "success": false,
  "message": "Meaningful error message",
  "error": "Meaningful error message",
  "code": "ERROR_CODE",
  "data": null
}
```

`message` and `error` contain the same text for compatibility with the frontend API client.

### Common status codes

| Status | Meaning |
| :--- | :--- |
| `200` | Successful read/mutation |
| `201` | Created lead or subscription request |
| `400` | Zod validation error, malformed JSON, or invalid state input |
| `401` | Missing/invalid session, inactive user, or invalid webhook signature |
| `403` | Authenticated but lacking required role, or inactive account at login |
| `404` | Resource not found |
| `409` | Duplicate lead enquiry or unique constraint conflict |
| `422` | Pending allocation retry still cannot allocate three providers |
| `500` | Unexpected server/database error |

## 2. Authentication

### `POST /api/auth/login` (public)

Request:

```json
{
  "email": "admin@prowider.io",
  "password": "<configured password>"
}
```

Behavior:
- Looks up user by lower-cased email.
- Compares password with `bcryptjs`.
- Rejects unknown email/password with `401 INVALID_CREDENTIALS`.
- Rejects an inactive account with `403 ACCOUNT_INACTIVE`.
- Sets `prowider_session` cookie: signed HMAC token, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=86400`; `Secure` when request protocol or `x-forwarded-proto` is HTTPS.

Response `200`:

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "uuid",
      "email": "admin@prowider.io",
      "name": "Admin User",
      "role": "admin"
    }
  }
}
```

### `POST /api/auth/logout`

Clears the `prowider_session` cookie with `Max-Age=0`.

### `GET /api/auth/me` (authenticated)

Returns the current user from the session token after database active/role re-check.

## 3. Public Customer Enquiry APIs

### `GET /api/services` (public)

Returns active services ordered by name, each with `id`, `name`, and `description`. Used by the enquiry form's service selector.

### `POST /api/leads` (public)

Creates a customer enquiry and immediately runs automatic distribution.

Request:

```json
{
  "customerName": "Aarav Sharma",
  "mobileNumber": "9876543210",
  "city": "Bengaluru",
  "serviceType": "Service 1",
  "description": "Need 2BHK shifting within Bengaluru"
}
```

Validation:
- `customerName`: trimmed, 2-100 characters.
- `mobileNumber`: 10 digits; starts with 6-9 or any 10 digits per shared regex.
- `city`: trimmed, 2-80 characters.
- `description`: trimmed, 10-1000 characters.
- Either `serviceId` or `serviceType` is required. Frontend sends `serviceType`.

Response `201` shape:

```json
{
  "success": true,
  "data": {
    "lead": {
      "id": "uuid",
      "leadCode": "LEAD-...",
      "customerName": "Aarav Sharma",
      "mobileNumber": "9876543210",
      "city": "Bengaluru",
      "serviceType": "Service 1",
      "description": "Need 2BHK shifting within Bengaluru",
      "status": "DISTRIBUTED",
      "assignedProviders": [
        {
          "providerId": "uuid",
          "providerCode": "PROV-001",
          "providerName": "Provider 1"
        }
      ],
      "createdAt": "2026-12-22T10:00:00.000Z"
    },
    "distributionStatus": "allocated",
    "failureReason": null
  }
}
```

When capacity or mandatory provider availability blocks allocation:
- Lead is still persisted with status `PENDING`.
- `distributionStatus` is `"pending_allocation"`.
- `failureReason` explains the blocker (for example an inactive or quota-exhausted mandatory provider).
- `assignedProviders` is empty.

Errors:
- `409 DUPLICATE_ENQUIRY` when `(mobileNumber, serviceId)` already exists.
- `400 VALIDATION_ERROR` for invalid fields.
- `404 NOT_FOUND` for unknown service.

## 4. Authenticated Read APIs

All routes in this section require a valid active user session.

### `GET /api/dashboard`

Returns the dashboard payload:

- `summary`: `totalLeads`, `totalProviders`, `activeProviders`, `pendingAllocations`, `totalLeadsThisMonth`, `availableMonthlyCapacity`.
- `providers`: provider list with current month quota (`leadsReceived`, `monthlyQuota`, `remainingQuota`, utilization, service coverage, active and subscription status) and `leads[]` — every received lead assignment with `allocationId`, `leadId`, `leadCode`, `customerName`, `mobileNumber`, `city`, `serviceType`, `description`, and `assignedAt` (newest first). The `/dashboard` provider sections use this payload for inline quota, received-lead lists, search, service filtering, and pagination.
- `chartData`: per-provider `received`, `remaining`, `quota`.
- `serviceBreakdown`: service name and enquiry count.
- `pendingAllocations`: up to 100 open pending rows with lead/customer/service/reason/attempt data.
- `notifications`: latest notification records.
- `subscriptions`: latest 30 subscriptions with payment status, amount, provider, and timestamps.
- `paymentEvents`: latest 30 webhook events with processing/signature status.

Monthly calculations use UTC (`currentQuotaPeriod`).

### `GET /api/providers`

Returns all providers with current month quota and utilization.

### `GET /api/providers/:id`

Returns provider profile, quota history, subscriptions, and lead assignments. Unknown id returns `404`.

### `PATCH /api/providers/:id` (admin only)

Request:

```json
{
  "isActive": false
}
```

Behavior:
- Validates `isActive` is a boolean.
- Updates provider active state and writes an audit log.
- Broadcasts `PROVIDER_UPDATED` SSE event.
- Deactivating a provider does not cancel historical assignments; it prevents future selection until reactivated.

Errors: `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `401`, `403`.

### `GET /api/leads`

Query parameters:

| Parameter | Description |
| :--- | :--- |
| `page` | Page number, default `1` |
| `limit` | Page size, default `10` |
| `search` | Matches lead code, customer name, or mobile number |
| `service` | Service name filter |
| `serviceId` | Service id filter |
| `providerId` | Filter by assigned provider |
| `date` | Date filter applied to lead creation |

Returns `{ items, pagination }` with pagination metadata and assigned provider summaries for each lead.

### `GET /api/notifications`

Lists provider notification records joined with assignment/lead/provider information, ordered for operations review.

### `GET /api/subscriptions`

Returns the latest 100 subscription requests with provider, payment and latest webhook event IDs, plus the latest 100 payment webhook events (including rejected-signature history).

Response shape:

```json
{
  "success": true,
  "data": {
    "subscriptions": [],
    "paymentEvents": []
  }
}
```

### `GET /api/allocations/pending`

Lists pending allocation rows with lead, service, reason, attempts, and last attempt time.

Response shape:

```json
{
  "success": true,
  "data": {
    "pendingAllocations": []
  }
}
```

## 5. Recovery, Subscription and Audit APIs

Recovery routes in this section require role `admin` (`403` for provider users). `POST /api/subscribe` requires any authenticated session (provider or admin). `GET /api/audit-logs` is admin-only.

### `GET /api/audit-logs` (admin only)

Returns the latest 100 audit log entries (newest first) with `action`, `entityType`, `entityId`, `details`, and creation timestamp for payment, webhook, allocation, and provider operations.

### `POST /api/allocations/:id/retry`

- `:id` may be a `pending_allocations.id` (preferred) or the related `lead.id`.
- Runs `distributeLeadById` again.
- On success returns `200` with status `allocated`, lead code, pending allocation id, assigned provider names, and message.
- If still blocked returns `422 ALLOCATION_PENDING` with the current failure reason.
- Each failed retry increments `pending_allocations.attempts`; a successful retry sets `status = RESOLVED` and `resolvedAt`.

### `POST /api/notifications/:id/retry`

- Retries a notification delivery.
- If already `SENT`, returns it unchanged with `retryCount` not incremented.
- Failed notification transitions to `SENT` and increments `retryCount` by 1.
- Does not create duplicate `LeadAssignment` rows or consume quota again.

### `POST /api/subscribe`

Request:

```json
{
  "providerId": "uuid"
}
```

Requires an authenticated admin or provider session; unauthenticated calls return `401`.

Creates/reuses a `PENDING` subscription and payment request (`999.00` INR, 10-lead quota) and returns its transaction reference. Does not activate the subscription or reset quota until a valid success webhook is processed. If the provider already has an `ACTIVE` subscription or seeded `ACTIVE` plan status, it is treated as a renewal and remains `ACTIVE` while the payment is pending; otherwise provider status becomes `PENDING`.

## 6. Payment Webhook API

### `POST /api/webhook/payment-success` (HMAC protected, no session)

Headers:

```text
Content-Type: application/json
x-webhook-signature: sha256=<hex hmac>
```

Signature is HMAC SHA-256 over the exact raw request body using `PAYMENT_WEBHOOK_SECRET`, compared with `crypto.timingSafeEqual`. `sha256=` prefix is optional for verification.

Request body examples:

```json
{
  "eventId": "evt_001",
  "paymentReference": "PAY-...",
  "status": "succeeded"
}
```

```json
{
  "eventId": "evt_002",
  "paymentReference": "PAY-...",
  "status": "failed",
  "reason": "Card declined"
}
```

Also accepts `transactionReference` as an alias for `paymentReference` and `eventType` as an alias for `status`.

### Processing order and outcomes

1. Signature verification occurs before trusting the payload. Invalid signatures:
   - return `401 INVALID_SIGNATURE`;
   - insert a `webhook_events` row with `signatureValid = false`, `processingStatus = REJECTED` (best-effort; unparseable payloads are stored as a raw preview);
   - write a `WEBHOOK_REJECTION` audit log.
2. Payload must be valid JSON object with `eventId`, reference, and status. Otherwise returns `400` (`INVALID_JSON`, `MISSING_FIELDS`, or `INVALID_STATUS`).
3. Payment must exist by `transactionReference`; otherwise `404 NOT_FOUND`.
4. Inside a transaction with the allocation advisory lock:
   - Insert webhook event with `skipDuplicates` on `event_id`.
   - If duplicate event id: return `200` with `{ processed: false, duplicate: true, ... }`, add no side effects/audit row, and omit `monthlyQuota`/`leadsReceived`.
   - Lock payment row `FOR UPDATE`.
   - **Success:** if already `SUCCESS`, mark event `DUPLICATE` and return duplicate. If payment is `FAILED`, mark event `DUPLICATE` and return duplicate without activating the subscription or resetting quota (a new request is required). Otherwise mark payment `SUCCESS`, expire other `ACTIVE` subscriptions for the provider, activate the request subscription for one month with quota 10, update provider to `ACTIVE` with quota 10, and upsert current UTC quota row to `allocatedCount = 0`, `quotaLimit = 10`.
   - **Failure:** if payment already `SUCCESS` or `FAILED`, mark event `DUPLICATE` and return duplicate/late-failure. Otherwise mark payment and attempt subscription `FAILED`; keep provider `ACTIVE` with quota unchanged when another active subscription exists or the provider already had an `ACTIVE` plan (including the seeded initial plan). Only a provider with no active plan becomes subscription `FAILED`/inactive.
   - Only a processed success response includes `monthlyQuota: 10` and `leadsReceived: 0`. Duplicate, late, or failed responses omit both fields.
5. Post-commit SSE events are broadcast for processed success/failure.

Typical success response:

```json
{
  "success": true,
  "data": {
    "processed": true,
    "duplicate": false,
    "paymentStatus": "SUCCESS",
    "providerName": "Provider 1",
    "message": "Subscription activated and monthly quota reset to 10.",
    "monthlyQuota": 10,
    "leadsReceived": 0
  }
}
```

Duplicate response is still HTTP `200` with `processed: false`, `duplicate: true`.

### Local signature example

```bash
BODY='{"eventId":"evt_demo_001","paymentReference":"PAY-XXXX","status":"succeeded"}'
SIG=$(node -e "const c=require('crypto');console.log(c.createHmac('sha256',process.env.PAYMENT_WEBHOOK_SECRET).update(process.argv[1]).digest('hex'))" "$BODY")
curl -X POST http://localhost:4000/api/webhook/payment-success \
  -H "Content-Type: application/json" \
  -H "x-webhook-signature: sha256=$SIG" \
  -d "$BODY"
```

## 7. Real-Time SSE API

### `GET /api/events` (authenticated)

- Requires active session (re-checked through `requireAuth`).
- Returns `text/event-stream` with `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.
- Supports replay through `Last-Event-ID` header or `lastEventId` query parameter using the in-memory ring buffer of the last 100 events.
- Emits an initial `CONNECTED` event.
- Sends a `: keepalive` comment every 15 seconds.

Event frame shape:

```text
event: message
data: {"type":"LEAD_DISTRIBUTED","eventId":"...","timestamp":"...","data":{...}}
```

Event types:
`CONNECTED`, `LEAD_SUBMITTED`, `LEAD_DISTRIBUTED`, `ALLOCATION_PENDING`, `LEAD_PENDING`, `PAYMENT_SUCCEEDED`, `PAYMENT_FAILED`, `SUBSCRIPTION_ACTIVATED`, `PROVIDER_UPDATED`, `PROVIDER_QUOTA_CHANGED`, `NOTIFICATION_UPDATED`, `NOTIFICATION_FAILED`.

## 8. Admin Test Tools APIs (`/api/test/*`, admin only)

| Method and path | Body | Purpose |
| :--- | :--- | :--- |
| `POST /api/test/generate-lead` | `{ "serviceType"?: "Service 1"|"Service 2"|"Service 3", "simulateNotificationFailure"?: boolean }` | Create/distribute one synthetic lead |
| `POST /api/test/generate-bulk` | `{ "count": 1..25, "serviceType"?: ... }` (default 10) | Dispatch `count` concurrent lead requests and report counts/results |
| `POST /api/test/payment-success` | `{ "providerCode"?: "PROV-001" }` | Create/reuse pending payment and process signed success webhook |
| `POST /api/test/payment-failed` | `{ "providerCode"?: "PROV-002" }` | Create/reuse pending payment and process signed failure webhook |
| `POST /api/test/duplicate-webhook` | none | Replay latest processed success event and report duplicate ignored |
| `POST /api/test/invalid-signature` | none | Submit forged signature and report `401` result |
| `GET /api/test/quotas` | none | Return provider quota snapshot |

Non-admin authenticated users receive `403`; unauthenticated callers receive `401`.

## 9. Error Code Reference

| Code | Typical HTTP status | Source |
| :--- | :--- | :--- |
| `VALIDATION_ERROR` | 400 | Zod failures, invalid provider PATCH body |
| `INVALID_CREDENTIALS` | 401 | Login failure |
| `ACCOUNT_INACTIVE` | 403 | Login for inactive user |
| `UNAUTHORIZED` | 401 | Missing session, invalid token, inactive user on requireAuth |
| `FORBIDDEN` | 403 | Wrong role for admin-only route |
| `DUPLICATE_ENQUIRY` | 409 | Duplicate mobile + service lead |
| `NOT_FOUND` | 404 | Unknown lead/provider/payment/service |
| `CONFLICT` | 409 | Prisma P2002 unique violation mapped generically |
| `ALLOCATION_PENDING` | 422 | Retry could not allocate three providers |
| `INVALID_SIGNATURE` | 401 | Webhook HMAC mismatch |
| `INVALID_JSON` | 400 | Malformed or non-object webhook JSON after valid signature |
| `MISSING_FIELDS` | 400 | Missing webhook event id/reference |
| `INVALID_STATUS` | 400 | Unsupported webhook status |
| `INTERNAL_ERROR` | 500 | Unexpected server/prisma error |
