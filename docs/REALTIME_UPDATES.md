# Dashboard updates

Production builds poll persisted dashboard data every five seconds. This supports updates across Vercel function instances. Development uses the SSE implementation described below.

## 1. Development SSE overview

Prowider uses Server-Sent Events (SSE) to push lead, quota, payment, subscription, provider, and notification updates to authenticated dashboards without polling. Implementation:

- Server endpoint: `backend/app/api/events/route.ts`
- Event registry and replay buffer: `backend/lib/services/event.service.ts`
- Client consumer: `frontend/hooks/use-realtime.ts`
- Dashboard and provider-detail pages call silent data refreshes when events arrive.

## 2. Endpoint

`GET /api/events`

- Requires an active authenticated session via `requireAuth()`; inactive or unauthenticated users receive plain-text `401 Unauthorized`.
- Runs on the Node.js runtime (`export const runtime = "nodejs"`) and is dynamic (`force-dynamic`).
- Response headers:
  - `Content-Type: text/event-stream; charset=utf-8`
  - `Cache-Control: no-cache, no-transform`
  - `Connection: keep-alive`
  - `X-Accel-Buffering: no`

### Stream initialization

1. Register the client with a generated UUID and stream controller.
2. Replay buffered events after `Last-Event-ID` header or `lastEventId` query parameter using `getReplayEvents`.
3. Emit `CONNECTED` event.
4. Start a 15-second interval sending `: keepalive` comments.
5. Remove client and clear interval on stream cancellation or enqueue failure.

## 3. Event Frame Format

```text
id: <eventId>
event: message
data: {"type":"LEAD_DISTRIBUTED","eventId":"uuid","timestamp":"ISO-8601","data":{...}}

```

Frontend parsing reads `event.type`, `event.eventId`, `event.timestamp`, and `event.data`. Event types are uppercase server-side; the frontend lowercases them for handler keys.

### Event types

| Type | Emitted when | Key data |
| :--- | :--- | :--- |
| `CONNECTED` | Stream opens | `message` |
| `LEAD_SUBMITTED` | Lead persisted before distribution | `leadId`, `serviceId` |
| `LEAD_DISTRIBUTED` | Allocation transaction commits | `leadId`, `leadCode`, `providerIds`, `providerNames`, `message` |
| `ALLOCATION_PENDING` | Allocation cannot complete | `leadId`, `leadCode`, `pendingAllocationId`, `message` |
| `PAYMENT_SUCCEEDED` | Processed success webhook | `paymentId`, `providerId`, `message` |
| `PAYMENT_FAILED` | Processed failure webhook | `paymentId`, `providerId`, `message` |
| `SUBSCRIPTION_ACTIVATED` | Successful subscription activation | `providerIds`, `message` |
| `PROVIDER_UPDATED` | Admin activates/deactivates provider | `providerId`, `providerName`, `isActive`, `message` |
| `PROVIDER_QUOTA_CHANGED` | Lead allocation quotas reserved | `providerIds` |
| `NOTIFICATION_UPDATED` | Notification delivered/retried | Notification data/message |
| `NOTIFICATION_FAILED` | Notification delivery failed | Notification data/message |

All broadcasts shown above occur **after** their database transaction commits (or after the lead row is persisted for `LEAD_SUBMITTED`), so clients do not receive an event for rolled-back state.

## 4. Replay Buffer and Reconnect

- The server keeps an in-memory ring buffer of the last 100 events (`HISTORY_LIMIT = 100`).
- Events are assigned a UUID `eventId` and stored before broadcasting to clients.
- On reconnect, the frontend appends its last seen id as `?lastEventId=...`; the server also accepts a `Last-Event-ID` header. If the id is found in the buffer, all events after it are replayed. If the id is absent or no longer in the buffer, no historical events are replayed and only the initial `CONNECTED` event is sent.
- The client stores seen event IDs in a Set (capped at 500), so a racing live event and replayed copy do not trigger duplicate handling.
- `useRealtime` manages reconnection explicitly with exponential backoff (1.5x, capped at 10 seconds) and exposes `connecting`, `connected`, `reconnecting`, and `disconnected` states. The header displays `Live SSE` with a status badge.
- On every `connected` event and every business event, dashboard hooks call silent refresh of `/api/dashboard` and `/api/leads`. This intentional refresh-on-connect behavior recovers state even when the server cannot replay history (for example after a backend restart).

## 5. Why Refresh Instead of Patching State?

- Dashboard data is a composite view (summary, providers, charts, pending allocations, notifications, subscriptions, payment events).
- A server event that only names affected provider ids would require duplicating all aggregation logic in the browser.
- Calling the existing read APIs after an event keeps server-side pagination/filtering authoritative and avoids drift.
- Tables and quota indicators re-render from fresh data.

## 6. Operational Characteristics

### Latency
Events are broadcast immediately after commit; browser refresh calls follow within the same event loop turn.

### Connection limits
Each open browser tab keeps one SSE connection. Next.js dev server and Node process must allow long-lived responses; buffering proxies must be disabled (`X-Accel-Buffering: no`) and reverse proxies configured to pass streaming responses and idle timeouts above the 15s heartbeat interval.

### Multi-instance limitation
The registry and replay buffer are process-local (`Set`/`Map` in module memory). If the backend is scaled to multiple instances behind a load balancer:

- A client connected to instance A will not receive events broadcast on instance B.
- Replay history differs per instance.

For production horizontal scaling, replace `event.service.ts` internals with Redis Pub/Sub or PostgreSQL `LISTEN/NOTIFY`, or pin SSE traffic to a single instance. This is documented in `KNOWN_LIMITATIONS.md`.

### Restart behavior
Restarting the backend drops in-memory replay history and open streams. Clients reconnect with their last seen id; because that id is no longer in the buffer, the server sends no replayed events. The client still performs a full silent refresh when it receives `CONNECTED`, so it converges to current database state.

## 7. Frontend Behavior

`useRealtime(enabled, onEvent)`:

- Creates `EventSource("/api/events")` when enabled.
- Sets connection status to `connecting`.
- On `open`, sets `connected`.
- On `onmessage`, parses JSON, deduplicates by `eventId`, invokes callback.
- On `onerror`, sets `reconnecting` and closes the source; schedules a reconnect attempt after a delay.
- Cleans up source, timers, and event handlers on unmount.

Dashboard toast mapping (lowercased event type):

- `lead_distributed` -> success "New Lead Distributed"
- `allocation_pending`, `lead_pending` -> info "Lead Pending Allocation"
- `payment_succeeded` -> success "Payment Confirmed"
- `payment_failed` -> error "Payment Failed"
- `subscription_activated` -> success "Subscription Activated"
- `notification_updated` -> success "Notification Delivered"
- `notification_failed` -> error "Notification Failed"
- `provider_updated` -> success "Provider Updated"

Provider detail page filters relevant provider events and refreshes the detail view; `connected` triggers a refresh.

### Verified end-to-end live workflow

Browser verification against the production build confirmed the two-tab workflow: with `/dashboard`
open in one tab and `/request-service` in another, submitting a Service 1 enquiry caused the
dashboard to update without a page reload (`load` event count stayed `0`). The `New Lead Distributed`
toast appeared, the new customer row and its fields appeared at the top of the `PROV-001` received
lead list, `Total Leads` changed `9 -> 10`, `PROV-001` total leads received changed `3 -> 4`, and
remaining quota changed `7 -> 6`. The same values were confirmed from `GET /api/dashboard`. This
works because dashboard refreshes are silent and `/api/dashboard` now includes each provider's
received-lead array, so provider sections, quota counters, and charts all re-render from fresh data.
