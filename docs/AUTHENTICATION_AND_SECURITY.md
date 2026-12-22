# Authentication and Security

## 1. Authentication Model

Prowider uses cookie-based sessions with signed tokens and database re-validation. No third-party identity provider is required.

### Login

`POST /api/auth/login`:

1. Validates email format and password presence with Zod.
2. Finds user by lower-cased email.
3. Compares password with bcrypt hash using `bcryptjs.compare`.
4. Rejects unknown user/password with `401 INVALID_CREDENTIALS` (same message for both to avoid account enumeration).
5. Rejects inactive user with `403 ACCOUNT_INACTIVE`.
6. Builds session payload `{ id, email, name, role, exp }` and signs it with HMAC SHA-256 using `AUTH_SECRET`.
7. Sets `prowider_session` cookie.

### Session token

Format: `<base64url(JSON payload)>.<base64url(HMAC-SHA256)>`

- Lifetime: 24 hours (`exp` timestamp in milliseconds).
- Signature verified with `crypto.timingSafeEqual` after length check.
- Invalid format, invalid signature, expired token, or malformed payload returns `null`.
- Payload is signed, not encrypted; it contains only id, email, name, role, and expiry. No password or secret is placed in the cookie.

### Cookie attributes

- `HttpOnly` - not readable by JavaScript.
- `SameSite=Lax` - sent on same-site navigation and same-origin API calls, reducing cross-site request risk.
- `Path=/`.
- `Max-Age=86400`.
- `Secure` when the backend sees HTTPS directly or `x-forwarded-proto: https` (for example behind a TLS-terminating proxy).

### Session validation on requests

`getSessionUser()` reads and verifies the cookie. `requireAuth(requiredRole?)` additionally loads the user from the database on every protected request:

- Rejects deleted or inactive accounts immediately (`401 UNAUTHORIZED`).
- Recomputes role from the current database record, so role changes take effect without waiting for token expiry.
- Enforces `admin` role for admin-only endpoints (`403 FORBIDDEN`).

SSE `/api/events` now uses `requireAuth()` as well, so a deactivated user cannot keep an existing stream open after reconnect/request validation.

## 2. Authorization Matrix

| Capability | Public | Provider | Admin |
| :--- | :---: | :---: | :---: |
| View landing, services list | Yes | Yes | Yes |
| Submit customer enquiry (`POST /api/leads`) | Yes | Yes | Yes |
| Login/logout/me | Yes | Yes | Yes |
| Dashboard, providers, leads, notifications, pending list | No | Yes | Yes |
| SSE stream | No | Yes | Yes |
| Provider PATCH (activate/deactivate) | No | No | Yes |
| Allocation retry | No | No | Yes |
| Notification retry | No | No | Yes |
| Subscription request (`/api/subscribe`) | No | Yes | Yes |
| `/api/test/*` all routes | No | No | Yes |
| Payment webhook | HMAC signature instead of session | - | - |

The frontend hides admin navigation for provider users and admin-only pages check `requireAdmin` in `useAuth`; backend enforcement is authoritative.

## 3. Password and Secret Handling

- Passwords stored only as bcrypt hashes; seed hashes passwords on first user creation and does not overwrite existing passwords on re-run.
- `AUTH_SECRET` and `PAYMENT_WEBHOOK_SECRET` are read from environment variables and require at least 16 characters. Missing or short values throw configuration errors (fail closed).
- Secrets live in `backend/.env` (ignored by `.gitignore`). Example files contain placeholders only.
- Admin/test credentials are read from environment variables, not hard-coded in source.
- `.env`, `.env.local`, and `.env.test` are ignored by backend/frontend gitignore rules.
- No secrets are exposed through `NEXT_PUBLIC_*` variables; frontend env only includes backend URL and API base URL.

## 4. Input Validation

- Zod schemas validate login, lead creation, subscriptions, and bulk test counts.
- Lead mobile accepts 10 digits (first digit 6-9 or any 10-digit per regex used consistently in frontend and backend).
- Strings are trimmed and length-limited.
- Provider PATCH requires `isActive` to be a strict boolean.
- Bulk lead `count` is limited to 1-25.
- Query parameters for pagination are clamped server-side (`page >= 1`, `limit` 1-50).
- Prisma parameterizes queries; raw SQL uses tagged template parameters (`Prisma.sql`/`$queryRaw` tagged templates), not string concatenation.

## 5. Webhook Security

See `WEBHOOK_SECURITY.md` for full detail. Summary:

- HMAC SHA-256 over exact raw request body with timing-safe comparison.
- Signature checked before trusting payload.
- Invalid signatures logged as `REJECTED` and return `401`.
- Unique `event_id` and payment status checks prevent replay/double reset.
- Payment/subscription update transaction serialized with allocation lock and payment row lock.

## 6. Transport and Browser Security

- Local development uses HTTP on localhost.
- Production must terminate TLS and set `x-forwarded-proto: https` or serve backend over HTTPS so cookies receive `Secure`.
- HttpOnly cookie reduces XSS token theft impact.
- React escapes rendered content by default; no `dangerouslySetInnerHTML` is used in application components.
- API errors return generic messages for unexpected failures; server logs retain details.
- No CORS headers are enabled; browser access is expected through same-origin frontend rewrite. A separate frontend domain deployment must use a same-origin proxy/rewrite or add a carefully scoped CORS/cookie strategy (see `DEPLOYMENT_GUIDE.md`).

## 7. Audit Trail

`audit_logs` captures:

- `LEAD_SUBMISSION` with mobile and service name.
- `LEAD_ALLOCATION` with chosen provider ids/codes/names and rotation position.
- `ALLOCATION_FAILURE` with reason, missing mandatory provider, pending allocation id.
- `WEBHOOK_REJECTION` with reason and transaction reference.
- `PAYMENT_CONFIRMATION` with event, provider, subscription, quota reset.
- `PAYMENT_FAILED` with event, reason.
- Provider activation/deactivation actions.

Admin dashboard exposes recent webhook events and notifications; audit logs are persisted for database/ops review.

## 8. Security Limitations

1. **No rate limiting** on public `POST /api/leads` or login. A production deployment should add platform or application-level throttling.
2. **No session revocation list**; logout clears cookie on client, but a copied token remains valid until expiry or until user is deactivated/role changed (which database re-check blocks). Rotating `AUTH_SECRET` invalidates all tokens.
3. **No password change/reset flow**; accounts are provisioned via seed/environment.
4. **No CSRF token** beyond `SameSite=Lax` and JSON content type. Sufficient for the assessment's same-origin flow; a dedicated token can be added for hardened production.
5. **No webhook timestamp tolerance**; relies on unique event id and payment status checks.
6. **Public lead endpoint** is intentionally unauthenticated for the customer form.
7. **Failed payment edge case** can deactivate a provider that has no existing active subscription or active plan. A failed attempt against a seeded `ACTIVE` plan or existing active renewal preserves the provider and quota; a late success webhook for the failed payment is ignored and needs a fresh request.
8. **SSE in-process** - active connection validation occurs on connect/reconnect only; already-open streams are not forcibly terminated when a user is deactivated.
