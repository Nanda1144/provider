-- Prowider database hardening migration
-- 1) Physical snake_case identifiers (tables & columns)
-- 2) Additive schema objects required by the assessment (pending allocations, webhook enum, timestamps, decimal money)
-- 3) Database-level CHECK constraints and indexes
-- 4) Safer foreign-key deletion policies for historical data
--
-- The migration is written as ALTER/RENAME statements so that existing hosted data is preserved.

-- ---------------------------------------------------------------------------
-- New enum values / types
-- ---------------------------------------------------------------------------

ALTER TYPE "SubscriptionStatus" ADD VALUE IF NOT EXISTS 'FAILED';

CREATE TYPE "PendingAllocationStatus" AS ENUM ('PENDING', 'RESOLVED', 'FAILED');

CREATE TYPE "WebhookProcessingStatus" AS ENUM (
  'RECEIVED',
  'PROCESSED',
  'DUPLICATE',
  'REJECTED',
  'FAILED'
);

-- ---------------------------------------------------------------------------
-- Rename tables to snake_case
-- ---------------------------------------------------------------------------

ALTER TABLE "User" RENAME TO users;
ALTER TABLE "Service" RENAME TO services;
ALTER TABLE "Provider" RENAME TO providers;
ALTER TABLE "ProviderService" RENAME TO provider_services;
ALTER TABLE "Lead" RENAME TO leads;
ALTER TABLE "LeadAssignment" RENAME TO lead_assignments;
ALTER TABLE "ProviderQuota" RENAME TO provider_quotas;
ALTER TABLE "AllocationRotation" RENAME TO allocation_rotations;
ALTER TABLE "Subscription" RENAME TO subscriptions;
ALTER TABLE "Payment" RENAME TO payments;
ALTER TABLE "WebhookEvent" RENAME TO webhook_events;
ALTER TABLE "Notification" RENAME TO notifications;
ALTER TABLE "AuditLog" RENAME TO audit_logs;

-- ---------------------------------------------------------------------------
-- Rename columns to snake_case
-- ---------------------------------------------------------------------------

ALTER TABLE users RENAME COLUMN "passwordHash" TO password_hash;
ALTER TABLE users RENAME COLUMN "createdAt" TO created_at;
ALTER TABLE users RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE services RENAME COLUMN "isActive" TO is_active;
ALTER TABLE services RENAME COLUMN "createdAt" TO created_at;
ALTER TABLE services RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE providers RENAME COLUMN "providerCode" TO provider_code;
ALTER TABLE providers RENAME COLUMN "isActive" TO is_active;
ALTER TABLE providers RENAME COLUMN "monthlyQuota" TO monthly_quota;
ALTER TABLE providers RENAME COLUMN "subscriptionStatus" TO subscription_status;
ALTER TABLE providers RENAME COLUMN "createdAt" TO created_at;
ALTER TABLE providers RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE provider_services RENAME COLUMN "providerId" TO provider_id;
ALTER TABLE provider_services RENAME COLUMN "serviceId" TO service_id;

ALTER TABLE leads RENAME COLUMN "leadCode" TO lead_code;
ALTER TABLE leads RENAME COLUMN "customerName" TO customer_name;
ALTER TABLE leads RENAME COLUMN "mobileNumber" TO mobile_number;
ALTER TABLE leads RENAME COLUMN "serviceId" TO service_id;
ALTER TABLE leads RENAME COLUMN "failureReason" TO failure_reason;
ALTER TABLE leads RENAME COLUMN "missingMandatoryProvider" TO missing_mandatory_provider;
ALTER TABLE leads RENAME COLUMN "createdAt" TO created_at;
ALTER TABLE leads RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE lead_assignments RENAME COLUMN "leadId" TO lead_id;
ALTER TABLE lead_assignments RENAME COLUMN "providerId" TO provider_id;
ALTER TABLE lead_assignments RENAME COLUMN "assignedAt" TO assigned_at;

ALTER TABLE provider_quotas RENAME COLUMN "providerId" TO provider_id;
ALTER TABLE provider_quotas RENAME COLUMN "allocatedCount" TO allocated_count;
ALTER TABLE provider_quotas RENAME COLUMN "quotaLimit" TO quota_limit;
ALTER TABLE provider_quotas RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE allocation_rotations RENAME COLUMN "serviceId" TO service_id;
ALTER TABLE allocation_rotations RENAME COLUMN "lastSelectedProviderId" TO last_selected_provider_id;
ALTER TABLE allocation_rotations RENAME COLUMN "rotationPosition" TO rotation_position;
ALTER TABLE allocation_rotations RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE subscriptions RENAME COLUMN "providerId" TO provider_id;
ALTER TABLE subscriptions RENAME COLUMN "startDate" TO start_date;
ALTER TABLE subscriptions RENAME COLUMN "endDate" TO end_date;
ALTER TABLE subscriptions RENAME COLUMN "createdAt" TO created_at;
ALTER TABLE subscriptions RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE payments RENAME COLUMN "providerId" TO provider_id;
ALTER TABLE payments RENAME COLUMN "subscriptionId" TO subscription_id;
ALTER TABLE payments RENAME COLUMN "transactionReference" TO transaction_reference;
ALTER TABLE payments RENAME COLUMN "createdAt" TO created_at;
ALTER TABLE payments RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE webhook_events RENAME COLUMN "eventId" TO event_id;
ALTER TABLE webhook_events RENAME COLUMN "paymentId" TO payment_id;
ALTER TABLE webhook_events RENAME COLUMN "eventType" TO event_type;
ALTER TABLE webhook_events RENAME COLUMN "signatureValid" TO signature_valid;
ALTER TABLE webhook_events RENAME COLUMN "processingStatus" TO processing_status;
ALTER TABLE webhook_events RENAME COLUMN "createdAt" TO created_at;
ALTER TABLE webhook_events RENAME COLUMN "processedAt" TO processed_at;

ALTER TABLE notifications RENAME COLUMN "leadAssignmentId" TO lead_assignment_id;
ALTER TABLE notifications RENAME COLUMN "providerId" TO provider_id;
ALTER TABLE notifications RENAME COLUMN "failureReason" TO failure_reason;
ALTER TABLE notifications RENAME COLUMN "retryCount" TO retry_count;
ALTER TABLE notifications RENAME COLUMN "lastAttemptAt" TO last_attempt_at;
ALTER TABLE notifications RENAME COLUMN "createdAt" TO created_at;
ALTER TABLE notifications RENAME COLUMN "updatedAt" TO updated_at;

ALTER TABLE audit_logs RENAME COLUMN "entityType" TO entity_type;
ALTER TABLE audit_logs RENAME COLUMN "entityId" TO entity_id;
ALTER TABLE audit_logs RENAME COLUMN "createdAt" TO created_at;

-- ---------------------------------------------------------------------------
-- Additive columns
-- ---------------------------------------------------------------------------

ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE provider_services
  ADD COLUMN created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE lead_assignments
  ADD COLUMN created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE provider_quotas
  ADD COLUMN created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Payments: integer -> DECIMAL(10,2)
ALTER TABLE payments ALTER COLUMN amount DROP DEFAULT;
ALTER TABLE payments ALTER COLUMN amount TYPE NUMERIC(10, 2) USING amount::numeric(10, 2);
ALTER TABLE payments ALTER COLUMN amount SET DEFAULT 999.00;

-- Webhook processing status: free-form text -> enum
ALTER TABLE webhook_events ALTER COLUMN processing_status DROP DEFAULT;
ALTER TABLE webhook_events
  ALTER COLUMN processing_status TYPE "WebhookProcessingStatus"
  USING (
    CASE processing_status
      WHEN 'processed' THEN 'PROCESSED'
      WHEN 'failed' THEN 'FAILED'
      WHEN 'rejected_signature' THEN 'REJECTED'
      WHEN 'ignored_duplicate' THEN 'DUPLICATE'
      WHEN 'duplicate' THEN 'DUPLICATE'
      ELSE 'RECEIVED'
    END
  )::"WebhookProcessingStatus";
ALTER TABLE webhook_events ALTER COLUMN processing_status SET DEFAULT 'RECEIVED';

-- ---------------------------------------------------------------------------
-- Pending allocations (recovery queue for leads that cannot be fully allocated)
-- ---------------------------------------------------------------------------

CREATE TABLE pending_allocations (
  id              TEXT NOT NULL,
  lead_id         TEXT NOT NULL,
  reason          TEXT NOT NULL,
  status          "PendingAllocationStatus" NOT NULL DEFAULT 'PENDING',
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TIMESTAMP(3),
  resolved_at     TIMESTAMP(3),
  created_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP(3) NOT NULL,

  CONSTRAINT pending_allocations_pkey PRIMARY KEY (id),
  CONSTRAINT pending_allocations_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX pending_allocations_lead_id_key ON pending_allocations(lead_id);
CREATE INDEX pending_allocations_status_created_at_idx ON pending_allocations(status, created_at);

-- Backfill recovery records for leads that are still waiting from before this migration.
INSERT INTO pending_allocations (id, lead_id, reason, status, attempts, created_at, updated_at)
SELECT
  gen_random_uuid()::text,
  l.id,
  COALESCE(l.failure_reason, 'Pending allocation (backfilled)'),
  'PENDING',
  0,
  l.created_at,
  CURRENT_TIMESTAMP
FROM leads l
WHERE l.status IN ('PENDING', 'PARTIALLY_ALLOCATED')
  AND NOT EXISTS (SELECT 1 FROM pending_allocations p WHERE p.lead_id = l.id);

-- ---------------------------------------------------------------------------
-- Foreign keys for add-on tables / relations
-- ---------------------------------------------------------------------------

ALTER TABLE allocation_rotations
  ADD CONSTRAINT allocation_rotations_last_selected_provider_id_fkey
  FOREIGN KEY (last_selected_provider_id) REFERENCES providers(id) ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Safer deletion policies for historical records
-- ---------------------------------------------------------------------------

ALTER TABLE lead_assignments DROP CONSTRAINT "LeadAssignment_leadId_fkey";
ALTER TABLE lead_assignments
  ADD CONSTRAINT lead_assignments_lead_id_fkey
  FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE lead_assignments DROP CONSTRAINT "LeadAssignment_providerId_fkey";
ALTER TABLE lead_assignments
  ADD CONSTRAINT lead_assignments_provider_id_fkey
  FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE provider_quotas DROP CONSTRAINT "ProviderQuota_providerId_fkey";
ALTER TABLE provider_quotas
  ADD CONSTRAINT provider_quotas_provider_id_fkey
  FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE subscriptions DROP CONSTRAINT "Subscription_providerId_fkey";
ALTER TABLE subscriptions
  ADD CONSTRAINT subscriptions_provider_id_fkey
  FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE payments DROP CONSTRAINT "Payment_providerId_fkey";
ALTER TABLE payments
  ADD CONSTRAINT payments_provider_id_fkey
  FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE payments DROP CONSTRAINT "Payment_subscriptionId_fkey";
ALTER TABLE payments
  ADD CONSTRAINT payments_subscription_id_fkey
  FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE notifications DROP CONSTRAINT "Notification_leadAssignmentId_fkey";
ALTER TABLE notifications
  ADD CONSTRAINT notifications_lead_assignment_id_fkey
  FOREIGN KEY (lead_assignment_id) REFERENCES lead_assignments(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE notifications DROP CONSTRAINT "Notification_providerId_fkey";
ALTER TABLE notifications
  ADD CONSTRAINT notifications_provider_id_fkey
  FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Align constraint/index names with Prisma's snake_case conventions
-- (The initial migration created PascalCase names.)
-- ---------------------------------------------------------------------------

ALTER TABLE users RENAME CONSTRAINT "User_pkey" TO users_pkey;
ALTER TABLE services RENAME CONSTRAINT "Service_pkey" TO services_pkey;
ALTER TABLE providers RENAME CONSTRAINT "Provider_pkey" TO providers_pkey;
ALTER TABLE provider_services RENAME CONSTRAINT "ProviderService_pkey" TO provider_services_pkey;
ALTER TABLE leads RENAME CONSTRAINT "Lead_pkey" TO leads_pkey;
ALTER TABLE lead_assignments RENAME CONSTRAINT "LeadAssignment_pkey" TO lead_assignments_pkey;
ALTER TABLE provider_quotas RENAME CONSTRAINT "ProviderQuota_pkey" TO provider_quotas_pkey;
ALTER TABLE allocation_rotations RENAME CONSTRAINT "AllocationRotation_pkey" TO allocation_rotations_pkey;
ALTER TABLE subscriptions RENAME CONSTRAINT "Subscription_pkey" TO subscriptions_pkey;
ALTER TABLE payments RENAME CONSTRAINT "Payment_pkey" TO payments_pkey;
ALTER TABLE webhook_events RENAME CONSTRAINT "WebhookEvent_pkey" TO webhook_events_pkey;
ALTER TABLE notifications RENAME CONSTRAINT "Notification_pkey" TO notifications_pkey;
ALTER TABLE audit_logs RENAME CONSTRAINT "AuditLog_pkey" TO audit_logs_pkey;

ALTER INDEX "User_email_key" RENAME TO users_email_key;
ALTER INDEX "Service_name_key" RENAME TO services_name_key;
ALTER INDEX "Provider_providerCode_key" RENAME TO providers_provider_code_key;
ALTER INDEX "Provider_email_key" RENAME TO providers_email_key;
ALTER INDEX "ProviderService_providerId_serviceId_key" RENAME TO provider_services_provider_id_service_id_key;
ALTER INDEX "Lead_leadCode_key" RENAME TO leads_lead_code_key;
ALTER INDEX "Lead_mobileNumber_serviceId_key" RENAME TO leads_mobile_number_service_id_key;
ALTER INDEX "LeadAssignment_leadId_providerId_key" RENAME TO lead_assignments_lead_id_provider_id_key;
ALTER INDEX "ProviderQuota_providerId_month_year_key" RENAME TO provider_quotas_provider_id_month_year_key;
ALTER INDEX "AllocationRotation_serviceId_key" RENAME TO allocation_rotations_service_id_key;
ALTER INDEX "Payment_transactionReference_key" RENAME TO payments_transaction_reference_key;
ALTER INDEX "WebhookEvent_eventId_key" RENAME TO webhook_events_event_id_key;
ALTER INDEX "Notification_leadAssignmentId_providerId_key" RENAME TO notifications_lead_assignment_id_provider_id_key;

ALTER INDEX "Lead_createdAt_idx" RENAME TO leads_created_at_idx;
ALTER INDEX "Lead_status_idx" RENAME TO leads_status_idx;
ALTER INDEX "AuditLog_action_idx" RENAME TO audit_logs_action_idx;
ALTER INDEX "AuditLog_createdAt_idx" RENAME TO audit_logs_created_at_idx;
DROP INDEX "LeadAssignment_providerId_idx";

ALTER TABLE provider_services RENAME CONSTRAINT "ProviderService_providerId_fkey" TO provider_services_provider_id_fkey;
ALTER TABLE provider_services RENAME CONSTRAINT "ProviderService_serviceId_fkey" TO provider_services_service_id_fkey;
ALTER TABLE leads RENAME CONSTRAINT "Lead_serviceId_fkey" TO leads_service_id_fkey;
ALTER TABLE allocation_rotations RENAME CONSTRAINT "AllocationRotation_serviceId_fkey" TO allocation_rotations_service_id_fkey;
ALTER TABLE webhook_events RENAME CONSTRAINT "WebhookEvent_paymentId_fkey" TO webhook_events_payment_id_fkey;

-- ---------------------------------------------------------------------------
-- CHECK constraints
-- ---------------------------------------------------------------------------

ALTER TABLE provider_quotas
  ADD CONSTRAINT provider_quotas_allocated_count_check CHECK (allocated_count >= 0);

ALTER TABLE provider_quotas
  ADD CONSTRAINT provider_quotas_quota_limit_check CHECK (quota_limit >= 0);

ALTER TABLE provider_quotas
  ADD CONSTRAINT provider_quotas_within_limit_check CHECK (allocated_count <= quota_limit);

ALTER TABLE provider_quotas
  ADD CONSTRAINT provider_quotas_month_check CHECK (month BETWEEN 1 AND 12);

ALTER TABLE provider_quotas
  ADD CONSTRAINT provider_quotas_year_check CHECK (year BETWEEN 2000 AND 2100);

ALTER TABLE payments
  ADD CONSTRAINT payments_amount_check CHECK (amount >= 0);

ALTER TABLE notifications
  ADD CONSTRAINT notifications_retry_count_check CHECK (retry_count >= 0);

ALTER TABLE pending_allocations
  ADD CONSTRAINT pending_allocations_attempts_check CHECK (attempts >= 0);

-- ---------------------------------------------------------------------------
-- Indexes required by query patterns and the assessment
-- ---------------------------------------------------------------------------

CREATE INDEX leads_service_id_created_at_idx ON leads(service_id, created_at);
CREATE INDEX lead_assignments_lead_id_idx ON lead_assignments(lead_id);
CREATE INDEX lead_assignments_provider_id_assigned_at_idx ON lead_assignments(provider_id, assigned_at);
CREATE INDEX provider_quotas_provider_id_year_month_idx ON provider_quotas(provider_id, year, month);
CREATE INDEX subscriptions_provider_id_status_idx ON subscriptions(provider_id, status);
CREATE INDEX payments_provider_id_status_idx ON payments(provider_id, status);
CREATE INDEX webhook_events_processing_status_created_at_idx ON webhook_events(processing_status, created_at);
CREATE INDEX notifications_status_created_at_idx ON notifications(status, created_at);
CREATE INDEX audit_logs_entity_type_entity_id_idx ON audit_logs(entity_type, entity_id);
