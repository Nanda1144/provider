import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { prisma } from "../lib/prisma";
import { signWebhookPayload } from "../lib/auth";
import { createAndDistributeLead } from "../lib/services/lead.service";
import { distributeLeadById, currentQuotaPeriod } from "../lib/services/distribution.service";
import { createSubscriptionRequest } from "../lib/services/subscription.service";
import { processPaymentWebhook } from "../lib/services/payment.service";
import { dispatchNotification } from "../lib/services/notification.service";
import { listProvidersWithLeads, setProviderActive } from "../lib/services/provider.service";

const hasRealDb =
  Boolean(process.env.DATABASE_URL) &&
  !String(process.env.DATABASE_URL).includes("[YOUR-DATABASE-PASSWORD]");

function uniqueMobile(prefix: string, salt: number): string {
  // prefix (2 digits) + 8 digits = 10 digit mobile number
  return `${prefix}${String(Date.now() + salt).slice(-8)}`;
}

describe("Prowider PostgreSQL Integration Suite", { skip: !hasRealDb }, () => {
  const testMobiles: string[] = [];
  const pendingLeadIds: string[] = [];

  before(async () => {
    await prisma.$connect();
  });

  after(async () => {
    const leads = await prisma.lead.findMany({
      where: { mobileNumber: { in: testMobiles } },
      select: { id: true },
    });
    const ids = leads.map((l) => l.id);
    if (ids.length > 0) {
      await prisma.$transaction([
        prisma.notification.deleteMany({ where: { leadAssignment: { leadId: { in: ids } } } }),
        prisma.leadAssignment.deleteMany({ where: { leadId: { in: ids } } }),
        prisma.pendingAllocation.deleteMany({ where: { leadId: { in: ids } } }),
        prisma.lead.deleteMany({ where: { id: { in: ids } } }),
      ]);
    }
    await prisma.provider.updateMany({
      where: { providerCode: { in: ["PROV-001", "PROV-002"] } },
      data: { isActive: true },
    });
    await prisma.$disconnect();
  });

  it("Initial setup: three services, eight providers, mappings, and quota 10", async () => {
    const services = await prisma.service.findMany({ orderBy: { name: "asc" } });
    assert.deepEqual(
      services.map((s) => s.name),
      ["Service 1", "Service 2", "Service 3"]
    );

    const expectedServices: Record<string, string[]> = {
      "PROV-001": ["Service 1", "Service 3"],
      "PROV-002": ["Service 1", "Service 3"],
      "PROV-003": ["Service 1", "Service 3"],
      "PROV-004": ["Service 1", "Service 3"],
      "PROV-005": ["Service 2", "Service 3"],
      "PROV-006": ["Service 2", "Service 3"],
      "PROV-007": ["Service 2", "Service 3"],
      "PROV-008": ["Service 2", "Service 3"],
    };

    const providers = await prisma.provider.findMany({
      include: { services: { include: { service: true } } },
      orderBy: { providerCode: "asc" },
    });
    assert.equal(providers.length, 8);

    for (const [code, expected] of Object.entries(expectedServices)) {
      const provider = providers.find((p) => p.providerCode === code);
      assert.ok(provider, `missing provider ${code}`);
      assert.equal(provider.monthlyQuota, 10);
      assert.equal(provider.isActive, true);
      assert.deepEqual(
        provider.services.map((ps) => ps.service.name).sort(),
        [...expected].sort()
      );
    }

    const { month, year } = currentQuotaPeriod();
    const quotas = await prisma.providerQuota.findMany({ where: { month, year } });
    assert.equal(quotas.length, 8);
    for (const quota of quotas) {
      assert.equal(quota.quotaLimit, 10);
    }
  });

  it("1-3, 7-9: Service rules, duplicate mobile+service rejection, different service acceptance, no duplicate assignments", async () => {
    const mobile = uniqueMobile("91", 0);
    testMobiles.push(mobile);

    const s1 = await createAndDistributeLead({
      customerName: "Int Test S1",
      mobileNumber: mobile,
      city: "Bengaluru",
      serviceType: "Service 1",
      description: "Integration test for Service 1 mandatory provider 1",
    });
    assert.equal(s1.distributionStatus, "allocated");
    assert.equal(s1.lead?.assignedProviders.length, 3);
    assert.ok(s1.lead?.assignedProviders.some((p) => p.providerCode === "PROV-001"));
    assert.equal(new Set(s1.lead?.assignedProviders.map((p) => p.providerId)).size, 3);

    // Duplicate mobile + same service must reject with 409
    await assert.rejects(
      () =>
        createAndDistributeLead({
          customerName: "Int Test S1 Dup",
          mobileNumber: mobile,
          city: "Bengaluru",
          serviceType: "Service 1",
          description: "Duplicate mobile for Service 1",
        }),
      (err: { status?: number }) => err.status === 409
    );

    // Same mobile + Service 2 must succeed and include Provider 5
    const s2 = await createAndDistributeLead({
      customerName: "Int Test S2",
      mobileNumber: mobile,
      city: "Mumbai",
      serviceType: "Service 2",
      description: "Integration test for Service 2 mandatory provider 5",
    });
    assert.equal(s2.distributionStatus, "allocated");
    assert.equal(s2.lead?.assignedProviders.length, 3);
    assert.ok(s2.lead?.assignedProviders.some((p) => p.providerCode === "PROV-005"));
    assert.ok(!s2.lead?.assignedProviders.some((p) => p.providerCode === "PROV-001"));

    // Service 3 must include Provider 1 and Provider 4
    const s3 = await createAndDistributeLead({
      customerName: "Int Test S3",
      mobileNumber: mobile,
      city: "Delhi",
      serviceType: "Service 3",
      description: "Integration test for Service 3 mandatory providers 1 and 4",
    });
    assert.equal(s3.distributionStatus, "allocated");
    assert.equal(s3.lead?.assignedProviders.length, 3);
    assert.ok(s3.lead?.assignedProviders.some((p) => p.providerCode === "PROV-001"));
    assert.ok(s3.lead?.assignedProviders.some((p) => p.providerCode === "PROV-004"));
    assert.equal(new Set(s3.lead?.assignedProviders.map((p) => p.providerId)).size, 3);

    // Database-level duplicate guard on (lead_id, provider_id)
    if (s1.lead) {
      const existing = await prisma.leadAssignment.findFirst({ where: { leadId: s1.lead.id } });
      assert.ok(existing);
      await assert.rejects(
        () =>
          prisma.leadAssignment.create({
            data: { leadId: existing.leadId, providerId: existing.providerId },
          }),
        (err: { code?: string }) => err.code === "P2002"
      );
      const count = await prisma.leadAssignment.count({ where: { leadId: s1.lead.id } });
      assert.equal(count, 3);
    }
  });

  it("10-12: Simultaneous submissions never exceed quotaLimit=10; exhaustion creates pending_allocations", async () => {
    const { month, year } = currentQuotaPeriod();
    await prisma.providerQuota.updateMany({
      where: { month, year },
      data: { allocatedCount: 0, quotaLimit: 10 },
    });

    const batch = Array.from({ length: 12 }, (_, idx) => {
      const mobile = uniqueMobile("78", idx);
      testMobiles.push(mobile);
      return createAndDistributeLead({
        customerName: `Concurrent ${idx}`,
        mobileNumber: mobile,
        city: "Pune",
        serviceType: "Service 1",
        description: "Concurrent lead distribution stress test",
      });
    });

    const results = await Promise.all(batch);
    assert.equal(results.length, 12);

    const allocated = results.filter((r) => r.distributionStatus === "allocated");
    const pending = results.filter((r) => r.distributionStatus === "pending_allocation");
    assert.equal(allocated.length, 10, "P1 must cap at quotaLimit=10");
    assert.equal(pending.length, 2);

    for (const r of allocated) {
      assert.equal(r.lead?.assignedProviders.length, 3);
      assert.equal(new Set(r.lead?.assignedProviders.map((p) => p.providerId)).size, 3);
      assert.ok(r.lead?.assignedProviders.some((p) => p.providerCode === "PROV-001"));
    }

    for (const r of pending) {
      assert.ok(r.lead);
      assert.equal(r.lead?.assignedProviders.length, 0);
      assert.match(r.failureReason ?? "", /exhausted the monthly quota/i);
      pendingLeadIds.push(r.lead.id);

      const pendingRow = await prisma.pendingAllocation.findUnique({
        where: { leadId: r.lead.id },
      });
      assert.ok(pendingRow, "pending allocation recovery row must exist");
      assert.equal(pendingRow?.status, "PENDING");
      assert.equal(pendingRow?.attempts, 1);
      assert.match(pendingRow?.reason ?? "", /Provider 1/);

      const leadRow = await prisma.lead.findUnique({ where: { id: r.lead.id } });
      assert.equal(leadRow?.status, "PENDING");
      assert.equal(leadRow?.missingMandatoryProvider, "Provider 1");
      const assignmentCount = await prisma.leadAssignment.count({
        where: { leadId: r.lead.id },
      });
      assert.equal(assignmentCount, 0);
    }

    const quotas = await prisma.providerQuota.findMany({ where: { month, year } });
    for (const q of quotas) {
      assert.ok(q.allocatedCount <= q.quotaLimit, `Quota exceeded for ${q.providerId}`);
    }
    const prov1 = await prisma.provider.findUnique({ where: { providerCode: "PROV-001" } });
    const p1Quota = quotas.find((q) => q.providerId === prov1?.id);
    assert.equal(p1Quota?.allocatedCount, 10);

    // DB CHECK constraint prevents allocated_count > quota_limit
    assert.ok(p1Quota);
    await assert.rejects(
      () =>
        prisma.providerQuota.update({
          where: { id: p1Quota.id },
          data: { allocatedCount: 11 },
        }),
      /check constraint|violates/i
    );
    const p1QuotaAfter = await prisma.providerQuota.findUnique({ where: { id: p1Quota.id } });
    assert.equal(p1QuotaAfter?.allocatedCount, 10);

    // Historical lead deletion is restricted while assignments exist
    const assignedLeadId = allocated[0].lead?.id;
    assert.ok(assignedLeadId);
    await assert.rejects(
      () => prisma.lead.delete({ where: { id: assignedLeadId } }),
      /RESTRICT|foreign key|violates/i
    );
  });

  it("10-way and 20-way simultaneous mixed-service requests respect quotas and recovery", async () => {
    const { month, year } = currentQuotaPeriod();

    // Fresh month ledger for a deterministic 10-way run.
    await prisma.providerQuota.updateMany({
      where: { month, year },
      data: { allocatedCount: 0, quotaLimit: 10 },
    });

    const batch10 = Array.from({ length: 10 }, (_, idx) => {
      const mobile = uniqueMobile("79", idx);
      testMobiles.push(mobile);
      return createAndDistributeLead({
        customerName: `Wave10 ${idx}`,
        mobileNumber: mobile,
        city: "Pune",
        serviceType: `Service ${(idx % 3) + 1}`,
        description: "10-way simultaneous mixed-service distribution test",
      });
    });
    const results10 = await Promise.all(batch10);
    assert.equal(results10.length, 10);
    assert.equal(
      results10.filter((r) => r.distributionStatus === "allocated").length,
      10,
      "10 simultaneous mixed-service leads should all allocate on fresh quotas"
    );
    for (const r of results10) {
      assert.equal(r.lead?.assignedProviders.length, 3);
      assert.equal(new Set(r.lead?.assignedProviders.map((p) => p.providerId)).size, 3);
    }

    // Reset quota only; rotation state intentionally persists.
    await prisma.providerQuota.updateMany({
      where: { month, year },
      data: { allocatedCount: 0, quotaLimit: 10 },
    });

    const batch20 = Array.from({ length: 20 }, (_, idx) => {
      const mobile = uniqueMobile("77", idx);
      testMobiles.push(mobile);
      return createAndDistributeLead({
        customerName: `Wave20 ${idx}`,
        mobileNumber: mobile,
        city: "Pune",
        serviceType: `Service ${(idx % 3) + 1}`,
        description: "20-way simultaneous mixed-service distribution test",
      });
    });
    const results20 = await Promise.all(batch20);
    assert.equal(results20.length, 20);

    const allocated20 = results20.filter((r) => r.distributionStatus === "allocated");
    const pending20 = results20.filter((r) => r.distributionStatus !== "allocated");
    assert.equal(allocated20.length, 17, "P1 quota caps three S1/S3 leads at 10");
    assert.equal(pending20.length, 3);

    for (const r of allocated20) {
      assert.equal(r.lead?.assignedProviders.length, 3);
      assert.equal(new Set(r.lead?.assignedProviders.map((p) => p.providerId)).size, 3);
    }
    for (const r of pending20) {
      assert.ok(r.lead);
      assert.equal(r.lead?.assignedProviders.length, 0);
      const pendingRow = await prisma.pendingAllocation.findUnique({
        where: { leadId: r.lead.id },
      });
      assert.equal(pendingRow?.status, "PENDING");
      assert.equal(pendingRow?.attempts, 1);
    }

    const quotas = await prisma.providerQuota.findMany({ where: { month, year } });
    for (const q of quotas) {
      assert.ok(q.allocatedCount <= q.quotaLimit, `Quota exceeded for ${q.providerId}`);
    }
    const prov1 = await prisma.provider.findUnique({ where: { providerCode: "PROV-001" } });
    const p1Quota = quotas.find((q) => q.providerId === prov1?.id);
    assert.equal(p1Quota?.allocatedCount, 10);

    // Ledger totals must equal persisted assignment rows for the allocated wave.
    for (const q of quotas) {
      const assignmentCount = await prisma.leadAssignment.count({
        where: {
          providerId: q.providerId,
          leadId: { in: allocated20.map((r) => r.lead!.id) },
        },
      });
      assert.ok(q.allocatedCount >= assignmentCount);
    }
  });

  it("13-18: Signature validation, idempotent duplicates, failed payment, quota reset and pending recovery", async () => {
    const prov1 = await prisma.provider.findUnique({ where: { providerCode: "PROV-001" } });
    assert.ok(prov1);
    const { month, year } = currentQuotaPeriod();

    const sub = await createSubscriptionRequest(prov1.id);
    assert.equal(sub.status, "PENDING");

    // Invalid signature -> 401 and rejected event is recorded
    const badEventId = `evt_bad_${crypto.randomBytes(4).toString("hex")}`;
    const badBody = JSON.stringify({
      eventId: badEventId,
      paymentReference: sub.transactionReference,
      status: "succeeded",
    });
    const rejectedBefore = await prisma.webhookEvent.count({
      where: { processingStatus: "REJECTED" },
    });
    await assert.rejects(
      () => processPaymentWebhook(badBody, "sha256=invalid"),
      (err: { status?: number }) => err.status === 401
    );
    const rejectedAfter = await prisma.webhookEvent.count({
      where: { processingStatus: "REJECTED" },
    });
    assert.equal(rejectedAfter, rejectedBefore + 1);

    // Valid success webhook -> activates subscription & resets quota to 10
    const okEventId = `evt_ok_${crypto.randomBytes(4).toString("hex")}`;
    const okBody = JSON.stringify({
      eventId: okEventId,
      paymentReference: sub.transactionReference,
      status: "succeeded",
    });
    const okRes = await processPaymentWebhook(okBody, `sha256=${signWebhookPayload(okBody)}`);
    assert.equal(okRes.processed, true);
    assert.equal(okRes.duplicate, false);
    assert.equal(okRes.paymentStatus, "SUCCESS");

    const payment = await prisma.payment.findUnique({
      where: { transactionReference: sub.transactionReference },
      include: { subscription: true },
    });
    assert.equal(payment?.status, "SUCCESS");
    assert.equal(payment?.subscription.status, "ACTIVE");
    const prov1After = await prisma.provider.findUnique({ where: { id: prov1.id } });
    assert.equal(prov1After?.subscriptionStatus, "ACTIVE");
    assert.equal(prov1After?.isActive, true);

    const quota = await prisma.providerQuota.findUnique({
      where: { providerId_month_year: { providerId: prov1.id, month, year } },
    });
    assert.equal(quota?.allocatedCount, 0);
    assert.equal(quota?.quotaLimit, 10);

    // Simulate usage after activation so duplicate/late webhooks can be proven
    // not to reset the quota a second time.
    await prisma.providerQuota.update({
      where: { providerId_month_year: { providerId: prov1.id, month, year } },
      data: { allocatedCount: 1 },
    });

    const processedEvent = await prisma.webhookEvent.findUnique({ where: { eventId: okEventId } });
    assert.equal(processedEvent?.processingStatus, "PROCESSED");
    assert.equal(processedEvent?.signatureValid, true);

    // Exact replay -> idempotent 200/duplicate, no second event row, no double reset
    const dupRes = await processPaymentWebhook(okBody, `sha256=${signWebhookPayload(okBody)}`);
    assert.equal(dupRes.processed, false);
    assert.equal(dupRes.duplicate, true);
    assert.equal(dupRes.paymentStatus, "SUCCESS");
    assert.equal(dupRes.monthlyQuota, undefined);
    assert.equal(dupRes.leadsReceived, undefined);
    const eventCount = await prisma.webhookEvent.count({ where: { eventId: okEventId } });
    assert.equal(eventCount, 1);
    const quotaAfterDup = await prisma.providerQuota.findUnique({
      where: { providerId_month_year: { providerId: prov1.id, month, year } },
    });
    assert.equal(quotaAfterDup?.allocatedCount, 1);

    // Late failure for an already successful payment must never downgrade it
    const lateFailEventId = `evt_late_${crypto.randomBytes(4).toString("hex")}`;
    const lateFailBody = JSON.stringify({
      eventId: lateFailEventId,
      paymentReference: sub.transactionReference,
      status: "failed",
      reason: "Late gateway timeout",
    });
    const lateRes = await processPaymentWebhook(
      lateFailBody,
      `sha256=${signWebhookPayload(lateFailBody)}`
    );
    assert.equal(lateRes.processed, false);
    assert.equal(lateRes.duplicate, true);
    assert.equal(lateRes.paymentStatus, "SUCCESS");
    const paymentAfterLate = await prisma.payment.findUnique({ where: { id: payment!.id } });
    assert.equal(paymentAfterLate?.status, "SUCCESS");
    const subAfterLate = await prisma.subscription.findUnique({
      where: { id: payment!.subscriptionId },
    });
    assert.equal(subAfterLate?.status, "ACTIVE");
    const lateEvent = await prisma.webhookEvent.findUnique({
      where: { eventId: lateFailEventId },
    });
    assert.equal(lateEvent?.processingStatus, "DUPLICATE");
    const quotaAfterLateFail = await prisma.providerQuota.findUnique({
      where: { providerId_month_year: { providerId: prov1.id, month, year } },
    });
    assert.equal(quotaAfterLateFail?.allocatedCount, 1);

    // Failed renewal must not remove the existing active subscription or quota
    const renewal = await createSubscriptionRequest(prov1.id);
    const failEventId = `evt_fail_${crypto.randomBytes(4).toString("hex")}`;
    const failBody = JSON.stringify({
      eventId: failEventId,
      paymentReference: renewal.transactionReference,
      status: "failed",
      reason: "Card declined",
    });
    const failRes = await processPaymentWebhook(
      failBody,
      `sha256=${signWebhookPayload(failBody)}`
    );
    assert.equal(failRes.processed, true);
    assert.equal(failRes.paymentStatus, "FAILED");

    const failedPayment = await prisma.payment.findUnique({
      where: { transactionReference: renewal.transactionReference },
      include: { subscription: true },
    });
    assert.equal(failedPayment?.status, "FAILED");
    assert.equal(failedPayment?.subscription.status, "FAILED");
    const provAfterFail = await prisma.provider.findUnique({ where: { id: prov1.id } });
    assert.equal(provAfterFail?.subscriptionStatus, "ACTIVE");
    assert.equal(provAfterFail?.isActive, true);
    const quotaAfterFail = await prisma.providerQuota.findUnique({
      where: { providerId_month_year: { providerId: prov1.id, month, year } },
    });
    assert.equal(quotaAfterFail?.allocatedCount, 1);
    assert.equal(quotaAfterFail?.quotaLimit, 10);

    // Late success for a failed payment must never activate the subscription
    // or reset the quota. A fresh subscription request is required instead.
    const lateOkEventId = `evt_late_ok_${crypto.randomBytes(4).toString("hex")}`;
    const lateOkBody = JSON.stringify({
      eventId: lateOkEventId,
      paymentReference: renewal.transactionReference,
      status: "succeeded",
    });
    const lateOkRes = await processPaymentWebhook(
      lateOkBody,
      `sha256=${signWebhookPayload(lateOkBody)}`
    );
    assert.equal(lateOkRes.processed, false);
    assert.equal(lateOkRes.duplicate, true);
    assert.equal(lateOkRes.paymentStatus, "FAILED");
    assert.equal(lateOkRes.monthlyQuota, undefined);
    assert.equal(lateOkRes.leadsReceived, undefined);

    const failedPaymentAfterLateOk = await prisma.payment.findUnique({
      where: { transactionReference: renewal.transactionReference },
      include: { subscription: true },
    });
    assert.equal(failedPaymentAfterLateOk?.status, "FAILED");
    assert.equal(failedPaymentAfterLateOk?.subscription.status, "FAILED");
    const lateOkEvent = await prisma.webhookEvent.findUnique({
      where: { eventId: lateOkEventId },
    });
    assert.equal(lateOkEvent?.processingStatus, "DUPLICATE");
    const provAfterLateOk = await prisma.provider.findUnique({ where: { id: prov1.id } });
    assert.equal(provAfterLateOk?.subscriptionStatus, "ACTIVE");
    assert.equal(provAfterLateOk?.isActive, true);
    const quotaAfterLateOk = await prisma.providerQuota.findUnique({
      where: { providerId_month_year: { providerId: prov1.id, month, year } },
    });
    assert.equal(quotaAfterLateOk?.allocatedCount, 1);
    assert.equal(quotaAfterLateOk?.quotaLimit, 10);

    // Initial failed request for a provider with an ACTIVE plan must not
    // deactivate that provider. Use a provider whose only active plan is the
    // seeded initial ACTIVE status (no existing subscription rows).
    const prov3 = await prisma.provider.findUnique({ where: { providerCode: "PROV-003" } });
    assert.ok(prov3);
    const prov3Before = await prisma.provider.findUnique({ where: { id: prov3.id } });
    assert.equal(prov3Before?.subscriptionStatus, "ACTIVE");
    const prov3Request = await createSubscriptionRequest(prov3.id);
    const prov3Pending = await prisma.provider.findUnique({ where: { id: prov3.id } });
    assert.equal(prov3Pending?.subscriptionStatus, "ACTIVE");
    const prov3FailEventId = `evt_fail_init_${crypto.randomBytes(4).toString("hex")}`;
    const prov3FailBody = JSON.stringify({
      eventId: prov3FailEventId,
      paymentReference: prov3Request.transactionReference,
      status: "failed",
      reason: "Initial plan renewal declined",
    });
    const prov3FailRes = await processPaymentWebhook(
      prov3FailBody,
      `sha256=${signWebhookPayload(prov3FailBody)}`
    );
    assert.equal(prov3FailRes.paymentStatus, "FAILED");
    const prov3AfterFail = await prisma.provider.findUnique({ where: { id: prov3.id } });
    assert.equal(prov3AfterFail?.subscriptionStatus, "ACTIVE");
    assert.equal(prov3AfterFail?.isActive, true);

    // Quota was reset -> a pending lead can now be retried successfully
    const pendingLeadId = pendingLeadIds[0];
    assert.ok(pendingLeadId);
    const retried = await distributeLeadById(pendingLeadId);
    assert.equal(retried.status, "DISTRIBUTED");
    assert.equal(retried.assignedProviders.length, 3);
    assert.ok(retried.assignedProviders.some((p) => p.providerCode === "PROV-001"));

    const pendingRow = await prisma.pendingAllocation.findUnique({
      where: { leadId: pendingLeadId },
    });
    assert.equal(pendingRow?.status, "RESOLVED");
    assert.ok(pendingRow?.resolvedAt);
    assert.equal(pendingRow?.attempts, 2);

    const assignmentCount = await prisma.leadAssignment.count({
      where: { leadId: pendingLeadId },
    });
    assert.equal(assignmentCount, 3);
    const quotaAfterRetry = await prisma.providerQuota.findUnique({
      where: { providerId_month_year: { providerId: prov1.id, month, year } },
    });
    assert.equal(quotaAfterRetry?.allocatedCount, 2);
    assert.equal(quotaAfterRetry?.quotaLimit, 10);
  });

  it("19-20: Notification failure & retry without duplicate assignments", async () => {
    const mobile = uniqueMobile("97", 0);
    testMobiles.push(mobile);

    const created = await createAndDistributeLead(
      {
        customerName: "Notif Retry Test",
        mobileNumber: mobile,
        city: "Chennai",
        serviceType: "Service 2",
        description: "Testing notification failure and retry recovery",
      },
      { simulateNotificationFailure: true }
    );
    assert.ok(created.lead);
    assert.equal(created.distributionStatus, "allocated");

    const notifications = await prisma.notification.findMany({
      where: { leadAssignment: { leadId: created.lead.id } },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(notifications.length, 3);
    const failedNotif = notifications.find((n) => n.status === "FAILED");
    assert.ok(failedNotif, "one notification must be persisted as FAILED");
    assert.equal(notifications.filter((n) => n.status === "SENT").length, 2);

    const retried = await dispatchNotification(failedNotif.id);
    assert.equal(retried.status, "SENT");
    assert.equal(retried.retryCount, 1);

    // Retrying an already delivered notification is a no-op
    const retriedAgain = await dispatchNotification(failedNotif.id);
    assert.equal(retriedAgain.status, "SENT");
    assert.equal(retriedAgain.retryCount, 1);

    const assignmentCount = await prisma.leadAssignment.count({
      where: { leadId: created.lead.id },
    });
    assert.equal(assignmentCount, 3);
    const notificationCount = await prisma.notification.count({
      where: { leadAssignment: { leadId: created.lead.id } },
    });
    assert.equal(notificationCount, 3);
  });

  it("5-6: Inactive provider exclusion (mandatory and pool) and retry after reactivation", async () => {
    const { month, year } = currentQuotaPeriod();
    await prisma.providerQuota.updateMany({
      where: { month, year },
      data: { allocatedCount: 0, quotaLimit: 10 },
    });
    const prov1 = await prisma.provider.findUnique({ where: { providerCode: "PROV-001" } });
    const prov2 = await prisma.provider.findUnique({ where: { providerCode: "PROV-002" } });
    assert.ok(prov1);
    assert.ok(prov2);

    await setProviderActive(prov1.id, false);

    const mobile = uniqueMobile("96", 0);
    testMobiles.push(mobile);

    const pending = await createAndDistributeLead({
      customerName: "Inactive Mandatory Test",
      mobileNumber: mobile,
      city: "Hyderabad",
      serviceType: "Service 1",
      description: "Testing mandatory provider inactive handling",
    });
    assert.equal(pending.distributionStatus, "pending_allocation");
    assert.ok(pending.lead);
    assert.match(pending.failureReason ?? "", /inactive/i);

    const pendingRow = await prisma.pendingAllocation.findUnique({
      where: { leadId: pending.lead.id },
    });
    assert.equal(pendingRow?.status, "PENDING");
    assert.equal(pendingRow?.attempts, 1);
    assert.match(pendingRow?.reason ?? "", /inactive/i);

    // Retry while still inactive keeps a single PENDING recovery row
    const stillPending = await distributeLeadById(pending.lead.id);
    assert.equal(stillPending.status, "PENDING");
    const pendingRowAfterRetry = await prisma.pendingAllocation.findUnique({
      where: { leadId: pending.lead.id },
    });
    assert.equal(pendingRowAfterRetry?.attempts, 2);
    const pendingRowCount = await prisma.pendingAllocation.count({
      where: { leadId: pending.lead.id },
    });
    assert.equal(pendingRowCount, 1);

    await setProviderActive(prov1.id, true);
    const retried = await distributeLeadById(pending.lead.id);
    assert.equal(retried.status, "DISTRIBUTED");
    assert.ok(retried.assignedProviders.some((p) => p.providerCode === "PROV-001"));

    const resolvedRow = await prisma.pendingAllocation.findUnique({
      where: { leadId: pending.lead.id },
    });
    assert.equal(resolvedRow?.status, "RESOLVED");
    assert.equal(resolvedRow?.attempts, 3);

    // A deactivated flexible-pool provider must be skipped, not fatal
    await setProviderActive(prov2.id, false);
    const poolMobile = uniqueMobile("95", 0);
    testMobiles.push(poolMobile);
    const poolLead = await createAndDistributeLead({
      customerName: "Inactive Pool Test",
      mobileNumber: poolMobile,
      city: "Kolkata",
      serviceType: "Service 1",
      description: "Testing inactive flexible pool provider exclusion",
    });
    assert.equal(poolLead.distributionStatus, "allocated");
    assert.equal(poolLead.lead?.assignedProviders.length, 3);
    assert.ok(!poolLead.lead?.assignedProviders.some((p) => p.providerCode === "PROV-002"));
    assert.ok(poolLead.lead?.assignedProviders.some((p) => p.providerCode === "PROV-001"));
    await setProviderActive(prov2.id, true);
  });

  it("Schema hardening: snake_case tables, indexes and numeric money column exist", async () => {
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
    `;
    const names = tables.map((t) => t.tablename);
    for (const expected of [
      "users",
      "services",
      "providers",
      "provider_services",
      "leads",
      "lead_assignments",
      "provider_quotas",
      "allocation_rotations",
      "pending_allocations",
      "subscriptions",
      "payments",
      "webhook_events",
      "notifications",
      "audit_logs",
    ]) {
      assert.ok(names.includes(expected), `missing table ${expected}`);
    }
    assert.ok(!names.includes("Lead"), "legacy PascalCase tables must be renamed");

    const indexes = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `;
    const indexNames = indexes.map((i) => i.indexname);
    for (const expected of [
      "lead_assignments_provider_id_assigned_at_idx",
      "pending_allocations_status_created_at_idx",
      "pending_allocations_lead_id_key",
      "webhook_events_event_id_key",
      "webhook_events_processing_status_created_at_idx",
    ]) {
      assert.ok(indexNames.includes(expected), `missing index ${expected}`);
    }

    const amountColumn = await prisma.$queryRaw<
      { data_type: string; numeric_precision: number | null; numeric_scale: number | null }[]
    >`
      SELECT data_type, numeric_precision, numeric_scale
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'amount'
    `;
    assert.equal(amountColumn[0]?.data_type, "numeric");
    assert.equal(Number(amountColumn[0]?.numeric_precision), 10);
    assert.equal(Number(amountColumn[0]?.numeric_scale), 2);
  });

  it("Feature 1: simultaneous duplicate mobile+service requests create exactly one lead; other service allowed", async () => {
    const { month, year } = currentQuotaPeriod();
    await prisma.providerQuota.updateMany({
      where: { month, year },
      data: { allocatedCount: 0, quotaLimit: 10 },
    });

    const mobile = uniqueMobile("92", 0);
    testMobiles.push(mobile);

    const attempts = await Promise.allSettled(
      Array.from({ length: 8 }, (_, idx) =>
        createAndDistributeLead({
          customerName: `Concurrent Duplicate ${idx + 1}`,
          mobileNumber: mobile,
          city: "Bengaluru",
          serviceType: "Service 1",
          description: "Concurrent duplicate enquiry for the same mobile and service",
        })
      )
    );

    const fulfilled = attempts.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof createAndDistributeLead>>> =>
        r.status === "fulfilled"
    );
    const rejected = attempts.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    );

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 7);
    for (const failure of rejected) {
      assert.equal(failure.reason.status, 409);
      assert.equal(failure.reason.code, "DUPLICATE_ENQUIRY");
    }

    const stored = await prisma.lead.findMany({
      where: { mobileNumber: mobile, service: { name: "Service 1" } },
      include: { assignments: true },
    });
    assert.equal(stored.length, 1);
    assert.equal(stored[0].assignments.length, 3);

    const otherService = await createAndDistributeLead({
      customerName: "Concurrent Duplicate Other Service",
      mobileNumber: mobile,
      city: "Bengaluru",
      serviceType: "Service 2",
      description: "Same mobile number submitting a different service concurrently",
    });
    assert.equal(otherService.distributionStatus, "allocated");
    assert.equal(otherService.lead?.assignedProviders.length, 3);
  });

  it("Feature 2: exact service rules, fair persistent rotation, and exactly three providers", async () => {
    const { month, year } = currentQuotaPeriod();
    const resetLedger = async () => {
      await prisma.providerQuota.updateMany({
        where: { month, year },
        data: { allocatedCount: 0, quotaLimit: 10 },
      });
    };
    const serviceByName = async (name: string) => {
      const service = await prisma.service.findUnique({ where: { name } });
      assert.ok(service, `missing service ${name}`);
      return service;
    };
    const setRotation = async (serviceId: string, position: number, lastSelectedProviderId: string | null = null) => {
      await prisma.allocationRotation.update({
        where: { serviceId },
        data: { rotationPosition: position, lastSelectedProviderId },
      });
    };
    let mobileIndex = 0;
    const nextMobile = () => {
      const mobile = uniqueMobile("81", mobileIndex++);
      testMobiles.push(mobile);
      return mobile;
    };
    const allocate = async (serviceType: string) => {
      const result = await createAndDistributeLead({
        customerName: `Feature 2 ${serviceType}`,
        mobileNumber: nextMobile(),
        city: "Bengaluru",
        serviceType,
        description: `Feature 2 deterministic allocation check for ${serviceType}`,
      });
      assert.equal(result.distributionStatus, "allocated");
      assert.ok(result.lead);
      const codes = result.lead.assignedProviders.map((p) => p.providerCode);
      assert.equal(codes.length, 3, "every lead must have exactly three providers");
      assert.equal(new Set(codes).size, 3, "provider must not receive the same lead twice");
      return codes;
    };

    // Service 1: P1 mandatory + 2 rotating from P2/P3/P4, fair over 6 leads.
    const s1 = await serviceByName("Service 1");
    await resetLedger();
    await setRotation(s1.id, 0);
    const s1Counts: Record<string, number> = { "PROV-002": 0, "PROV-003": 0, "PROV-004": 0 };
    const s1Pairs: Record<string, number> = { "PROV-002+PROV-003": 0, "PROV-002+PROV-004": 0, "PROV-003+PROV-004": 0 };
    for (let i = 0; i < 6; i++) {
      const codes = await allocate("Service 1");
      assert.ok(codes.includes("PROV-001"), "Service 1 must include Provider 1");
      const pool = codes.filter((c) => c !== "PROV-001").sort();
      assert.equal(pool.length, 2);
      assert.ok(pool.every((c) => ["PROV-002", "PROV-003", "PROV-004"].includes(c)));
      for (const code of pool) s1Counts[code] += 1;
      s1Pairs[`${pool[0]}+${pool[1]}`] += 1;
    }
    assert.deepEqual(s1Counts, { "PROV-002": 4, "PROV-003": 4, "PROV-004": 4 });
    assert.deepEqual(s1Pairs, {
      "PROV-002+PROV-003": 2,
      "PROV-002+PROV-004": 2,
      "PROV-003+PROV-004": 2,
    });
    const s1Rotation = await prisma.allocationRotation.findUnique({ where: { serviceId: s1.id } });
    assert.equal(s1Rotation?.rotationPosition, 0);
    assert.ok(s1Rotation?.lastSelectedProviderId);

    // Persisted cursor is the source of truth: forcing position 2 selects P4 then P2.
    await setRotation(s1.id, 2);
    const resumedCodes = (await allocate("Service 1")).sort();
    assert.deepEqual(resumedCodes, ["PROV-001", "PROV-002", "PROV-004"]);
    const s1RotationAfterResume = await prisma.allocationRotation.findUnique({
      where: { serviceId: s1.id },
    });
    assert.equal(s1RotationAfterResume?.rotationPosition, 1);

    // Service 2: P5 mandatory + 2 rotating from P6/P7/P8, fair over 3 leads.
    const s2 = await serviceByName("Service 2");
    await resetLedger();
    await setRotation(s2.id, 0);
    const s2Counts: Record<string, number> = { "PROV-006": 0, "PROV-007": 0, "PROV-008": 0 };
    for (let i = 0; i < 3; i++) {
      const codes = await allocate("Service 2");
      assert.ok(codes.includes("PROV-005"), "Service 2 must include Provider 5");
      const pool = codes.filter((c) => c !== "PROV-005");
      assert.equal(pool.length, 2);
      assert.ok(pool.every((c) => ["PROV-006", "PROV-007", "PROV-008"].includes(c)));
      for (const code of pool) s2Counts[code] += 1;
    }
    assert.deepEqual(s2Counts, { "PROV-006": 2, "PROV-007": 2, "PROV-008": 2 });

    // Service 3: P1 and P4 mandatory + 1 rotating from the six remaining providers.
    const s3 = await serviceByName("Service 3");
    await resetLedger();
    await setRotation(s3.id, 0);
    const s3Pool = ["PROV-002", "PROV-003", "PROV-005", "PROV-006", "PROV-007", "PROV-008"];
    const s3Counts: Record<string, number> = Object.fromEntries(s3Pool.map((c) => [c, 0]));
    for (let i = 0; i < 6; i++) {
      const codes = await allocate("Service 3");
      assert.ok(codes.includes("PROV-001"), "Service 3 must include Provider 1");
      assert.ok(codes.includes("PROV-004"), "Service 3 must include Provider 4");
      const pool = codes.filter((c) => c !== "PROV-001" && c !== "PROV-004");
      assert.equal(pool.length, 1);
      assert.ok(s3Pool.includes(pool[0]), `unexpected Service 3 pool provider ${pool[0]}`);
      s3Counts[pool[0]] += 1;
    }
    assert.deepEqual(s3Counts, Object.fromEntries(s3Pool.map((c) => [c, 1])));
    const s3Rotation = await prisma.allocationRotation.findUnique({ where: { serviceId: s3.id } });
    assert.equal(s3Rotation?.rotationPosition, 0);
  });

  it("Feature 3: dashboard exposes all eight provider sections with quotas and received leads", async () => {
    const mobile = uniqueMobile("83", 0);
    testMobiles.push(mobile);
    const lead = await createAndDistributeLead({
      customerName: "Feature 3 Dashboard Lead",
      mobileNumber: mobile,
      city: "Pune",
      serviceType: "Service 1",
      description: "Dashboard provider section verification lead",
    });
    assert.equal(lead.distributionStatus, "allocated");
    assert.ok(lead.lead);

    const providers = await listProvidersWithLeads();
    assert.equal(providers.length, 8);

    for (const provider of providers) {
      assert.equal(typeof provider.monthlyQuota, "number");
      assert.equal(typeof provider.leadsReceived, "number");
      assert.equal(typeof provider.remainingQuota, "number");
      assert.ok(Array.isArray(provider.leads));
      assert.equal(provider.remainingQuota, Math.max(0, provider.monthlyQuota - provider.leadsReceived));
    }

    const assignedProviderIds = lead.lead.assignedProviders.map((p) => p.providerId);
    for (const providerId of assignedProviderIds) {
      const provider = providers.find((p) => p.id === providerId);
      assert.ok(provider, `missing dashboard provider ${providerId}`);
      const received = provider.leads.find((l) => l.leadId === lead.lead?.id);
      assert.ok(received, `provider ${provider.providerCode} is missing the received lead`);
      assert.equal(received.customerName, "Feature 3 Dashboard Lead");
      assert.equal(received.mobileNumber, mobile);
      assert.equal(received.city, "Pune");
      assert.equal(received.serviceType, "Service 1");
      assert.equal(received.description, "Dashboard provider section verification lead");
      assert.ok(!Number.isNaN(new Date(received.assignedAt).getTime()));
      assert.ok(received.leadCode.length > 0);
    }
  });

  it("Feature 6: 20 simultaneous leads preserve database invariants and concurrent retries stay idempotent", async () => {
    const { month, year } = currentQuotaPeriod();
    await prisma.provider.updateMany({ data: { isActive: true } });
    await prisma.providerQuota.updateMany({
      where: { month, year },
      data: { allocatedCount: 0, quotaLimit: 10 },
    });

    const mobiles = Array.from({ length: 20 }, (_, idx) => {
      const mobile = uniqueMobile("76", idx);
      testMobiles.push(mobile);
      return mobile;
    });
    const services = ["Service 1", "Service 2", "Service 3"];
    const results = await Promise.all(
      mobiles.map((mobile, idx) =>
        createAndDistributeLead({
          customerName: `Feature 6 Simultaneous ${idx + 1}`,
          mobileNumber: mobile,
          city: "Pune",
          serviceType: services[idx % 3],
          description: "Feature 6 20-way simultaneous invariant verification lead",
        })
      )
    );

    const leadIds = results.map((result) => {
      assert.ok(result.lead);
      return result.lead.id;
    });
    assert.equal(new Set(leadIds).size, 20);

    const persistedLeads = await prisma.lead.findMany({
      where: { id: { in: leadIds } },
      include: { assignments: true, pendingAllocation: true },
    });
    assert.equal(persistedLeads.length, 20);
    assert.equal(
      new Set(persistedLeads.map((l) => `${l.mobileNumber}|${l.serviceId}`)).size,
      20,
      "batch must contain 20 distinct mobile+service pairs"
    );

    const assignments = persistedLeads.flatMap((l) => l.assignments);
    const assignmentKeys = assignments.map((a) => `${a.leadId}|${a.providerId}`);
    assert.equal(
      new Set(assignmentKeys).size,
      assignments.length,
      "no duplicate lead/provider assignment rows"
    );

    const allocated = persistedLeads.filter((l) => l.status === "DISTRIBUTED");
    const pending = persistedLeads.filter((l) => l.status === "PENDING");
    assert.equal(allocated.length, 17);
    assert.equal(pending.length, 3);
    assert.equal(allocated.length + pending.length, 20);
    assert.equal(assignments.length, allocated.length * 3);

    for (const lead of allocated) {
      assert.equal(lead.assignments.length, 3);
      assert.equal(new Set(lead.assignments.map((a) => a.providerId)).size, 3);
      assert.equal(lead.pendingAllocation, null);
      assert.equal(lead.failureReason, null);
    }
    for (const lead of pending) {
      assert.equal(lead.assignments.length, 0);
      assert.equal(lead.pendingAllocation?.status, "PENDING");
      assert.equal(lead.pendingAllocation?.attempts, 1);
      assert.equal(lead.failureReason, lead.pendingAllocation?.reason);
      assert.match(lead.pendingAllocation?.reason ?? "", /quota/i);
    }

    const quotas = await prisma.providerQuota.findMany({ where: { month, year } });
    for (const quota of quotas) {
      assert.ok(quota.allocatedCount >= 0 && quota.allocatedCount <= quota.quotaLimit);
      const batchAssignments = assignments.filter(
        (assignment) => assignment.providerId === quota.providerId
      ).length;
      assert.equal(
        quota.allocatedCount,
        batchAssignments,
        `quota ledger must match committed batch assignments for ${quota.providerId}`
      );
    }
    const prov1 = await prisma.provider.findUnique({ where: { providerCode: "PROV-001" } });
    const p1Quota = quotas.find((q) => q.providerId === prov1?.id);
    assert.equal(p1Quota?.allocatedCount, 10);

    // Concurrent retries of the same pending lead must allocate it exactly once.
    const targetPending = pending[0];
    assert.ok(targetPending);
    await prisma.providerQuota.updateMany({
      where: { month, year },
      data: { allocatedCount: 0, quotaLimit: 10 },
    });
    const retryResults = await Promise.all(
      Array.from({ length: 6 }, () => distributeLeadById(targetPending.id))
    );
    for (const retried of retryResults) {
      assert.equal(retried.status, "DISTRIBUTED");
    }

    const retriedLead = await prisma.lead.findUnique({
      where: { id: targetPending.id },
      include: { assignments: true, pendingAllocation: true },
    });
    assert.ok(retriedLead);
    assert.equal(retriedLead.status, "DISTRIBUTED");
    assert.equal(retriedLead.assignments.length, 3);
    assert.equal(new Set(retriedLead.assignments.map((a) => a.providerId)).size, 3);
    assert.equal(retriedLead.pendingAllocation?.status, "RESOLVED");
    assert.equal(retriedLead.pendingAllocation?.attempts, 2);

    const quotasAfterRetry = await prisma.providerQuota.findMany({ where: { month, year } });
    assert.equal(
      quotasAfterRetry.reduce((sum, q) => sum + q.allocatedCount, 0),
      3,
      "retry must reserve quota exactly once"
    );
    for (const quota of quotasAfterRetry) {
      const expected: number = retriedLead.assignments.filter(
        (assignment) => assignment.providerId === quota.providerId
      ).length;
      assert.equal(quota.allocatedCount, expected);
      assert.ok(quota.allocatedCount <= quota.quotaLimit);
    }
  });
});
