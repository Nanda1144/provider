# Entity Relationship Diagram

The diagram below reflects the physical PostgreSQL schema defined in `database/prisma/schema.prisma`. `users` and `audit_logs` are independent identity/audit tables; `audit_logs.entity_id` is a logical reference and intentionally has no foreign key.

```mermaid
erDiagram
  users {
    text id PK
    text email UK
    text name
    text password_hash
    text role
    boolean is_active
    timestamp created_at
    timestamp updated_at
  }

  services {
    text id PK
    text name UK
    text description
    boolean is_active
    timestamp created_at
    timestamp updated_at
  }

  providers {
    text id PK
    text provider_code UK
    text name
    text email UK
    text phone
    boolean is_active
    int monthly_quota
    text subscription_status
    timestamp created_at
    timestamp updated_at
  }

  provider_services {
    text id PK
    text provider_id FK
    text service_id FK
    timestamp created_at
  }

  leads {
    text id PK
    text lead_code UK
    text customer_name
    text mobile_number
    text city
    text service_id FK
    text description
    text status
    text failure_reason
    text missing_mandatory_provider
    timestamp created_at
    timestamp updated_at
  }

  lead_assignments {
    text id PK
    text lead_id FK
    text provider_id FK
    timestamp assigned_at
    text status
    timestamp created_at
  }

  provider_quotas {
    text id PK
    text provider_id FK
    int month
    int year
    int allocated_count
    int quota_limit
    timestamp created_at
    timestamp updated_at
  }

  allocation_rotations {
    text id PK
    text service_id FK
    text last_selected_provider_id FK
    int rotation_position
    timestamp updated_at
  }

  pending_allocations {
    text id PK
    text lead_id FK
    text reason
    text status
    int attempts
    timestamp last_attempt_at
    timestamp resolved_at
    timestamp created_at
    timestamp updated_at
  }

  subscriptions {
    text id PK
    text provider_id FK
    text status
    timestamp start_date
    timestamp end_date
    int quota
    timestamp created_at
    timestamp updated_at
  }

  payments {
    text id PK
    text provider_id FK
    text subscription_id FK
    decimal amount
    text status
    text transaction_reference UK
    timestamp created_at
    timestamp updated_at
  }

  webhook_events {
    text id PK
    text event_id UK
    text payment_id FK
    text event_type
    boolean signature_valid
    text processing_status
    json payload
    timestamp created_at
    timestamp processed_at
  }

  notifications {
    text id PK
    text lead_assignment_id FK
    text provider_id FK
    text status
    text failure_reason
    int retry_count
    timestamp last_attempt_at
    timestamp created_at
    timestamp updated_at
  }

  audit_logs {
    text id PK
    text action
    text entity_type
    text entity_id
    json details
    timestamp created_at
  }

  providers ||--o{ provider_services : covers
  services ||--o{ provider_services : covered_by
  services ||--o{ leads : receives
  leads ||--o{ lead_assignments : assigned
  providers ||--o{ lead_assignments : receives
  providers ||--o{ provider_quotas : has
  services ||--|| allocation_rotations : rotates
  providers o|--o{ allocation_rotations : last_selected
  leads ||--o| pending_allocations : recovery
  providers ||--o{ subscriptions : subscribes
  subscriptions ||--o{ payments : billed
  providers ||--o{ payments : pays
  payments o|--o{ webhook_events : audited_by
  lead_assignments ||--o{ notifications : notifies
  providers ||--o{ notifications : receives
```

## Relationship Notes

| Relationship | Cardinality | Delete behavior |
| :--- | :--- | :--- |
| `providers` to `provider_services` | one-to-many | Cascade |
| `services` to `provider_services` | one-to-many | Cascade |
| `services` to `leads` | one-to-many | Restrict |
| `leads` to `lead_assignments` | one-to-many | Restrict |
| `providers` to `lead_assignments` | one-to-many | Restrict |
| `providers` to `provider_quotas` | one-to-many | Restrict |
| `services` to `allocation_rotations` | one-to-one | Cascade |
| `providers` to `allocation_rotations` (`last_selected`) | one-to-many, optional | Set null |
| `leads` to `pending_allocations` | one-to-one, optional | Restrict |
| `providers` to `subscriptions` | one-to-many | Restrict |
| `subscriptions` to `payments` | one-to-many | Restrict |
| `providers` to `payments` | one-to-many | Restrict |
| `payments` to `webhook_events` | one-to-many, optional | Set null |
| `lead_assignments` to `notifications` | one-to-many | Restrict |
| `providers` to `notifications` | one-to-many | Restrict |

## Important Unique Keys

- `leads (mobile_number, service_id)` - duplicate enquiry prevention.
- `lead_assignments (lead_id, provider_id)` - no duplicate delivery to a provider.
- `provider_quotas (provider_id, month, year)` - one UTC monthly ledger.
- `allocation_rotations (service_id)` - one cursor per service.
- `pending_allocations (lead_id)` - one recovery row per lead.
- `webhook_events (event_id)` - payment webhook idempotency.
- `notifications (lead_assignment_id, provider_id)` - one notification per assignment/provider.

## Enum Reference

| Enum | Values |
| :--- | :--- |
| `UserRole` | `ADMIN`, `PROVIDER` |
| `LeadStatus` | `PENDING`, `DISTRIBUTED`, `PARTIALLY_ALLOCATED`, `FAILED` |
| `AssignmentStatus` | `ASSIGNED`, `CANCELLED` |
| `PaymentStatus` | `PENDING`, `SUCCESS`, `FAILED` |
| `NotificationStatus` | `PENDING`, `SENT`, `FAILED` |
| `SubscriptionStatus` | `ACTIVE`, `PENDING`, `INACTIVE`, `FAILED`, `EXPIRED` |
| `PendingAllocationStatus` | `PENDING`, `RESOLVED`, `FAILED` |
| `WebhookProcessingStatus` | `RECEIVED`, `PROCESSED`, `DUPLICATE`, `REJECTED`, `FAILED` |
