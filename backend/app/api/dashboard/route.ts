import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { listProvidersWithLeads } from "@/lib/services/provider.service";
import { listNotifications } from "@/lib/services/notification.service";
import { currentQuotaPeriod } from "@/lib/services/distribution.service";

export async function GET() {
  try {
    await requireAuth();

    const now = new Date();
    const { month, year } = currentQuotaPeriod(now);
    const monthStart = new Date(Date.UTC(year, month - 1, 1));

    const [
      providers,
      totalLeads,
      totalLeadsThisMonth,
      pendingAllocations,
      notifications,
      subscriptions,
      webhookEvents,
      services,
    ] = await Promise.all([
      listProvidersWithLeads(),
      prisma.lead.count(),
      prisma.lead.count({ where: { createdAt: { gte: monthStart } } }),
      prisma.pendingAllocation.findMany({
        where: { status: "PENDING" },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { lead: { include: { service: true } } },
      }),
      listNotifications(),
      prisma.subscription.findMany({
        orderBy: { createdAt: "desc" },
        take: 30,
        include: {
          provider: true,
          payments: {
            orderBy: { createdAt: "desc" },
            include: {
              webhookEvents: {
                orderBy: { createdAt: "desc" },
                take: 1,
                select: { eventId: true },
              },
            },
          },
        },
      }),
      prisma.webhookEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 30,
        include: { payment: { include: { provider: true } } },
      }),
      prisma.service.findMany({
        include: { _count: { select: { leads: true } } },
        orderBy: { name: "asc" },
      }),
    ]);

    const activeProviders = providers.filter((p) => p.isActive).length;
    const availableMonthlyCapacity = providers.reduce(
      (sum, p) => sum + (p.isActive ? p.remainingQuota : 0),
      0
    );

    return ok({
      summary: {
        totalLeads,
        totalProviders: providers.length,
        activeProviders,
        pendingAllocations: pendingAllocations.length,
        totalLeadsThisMonth,
        availableMonthlyCapacity,
      },
      providers,
      chartData: providers.map((p) => ({
        name: p.name,
        received: p.leadsReceived,
        remaining: p.remainingQuota,
        quota: p.monthlyQuota,
      })),
      serviceBreakdown: services.map((s) => ({
        service: s.name,
        count: s._count.leads,
      })),
      pendingAllocations: pendingAllocations.map((pa) => ({
        id: pa.id,
        leadId: pa.leadId,
        leadCode: pa.lead.leadCode,
        customerName: pa.lead.customerName,
        mobileNumber: pa.lead.mobileNumber,
        city: pa.lead.city,
        serviceType: pa.lead.service.name,
        allocationStatus: "pending_allocation",
        failureReason: pa.reason || pa.lead.failureReason || "Insufficient eligible providers",
        attempts: pa.attempts,
        lastAttemptAt: pa.lastAttemptAt?.toISOString() ?? null,
        submittedAt: pa.lead.createdAt.toISOString(),
      })),
      notifications,
      subscriptions: subscriptions.map((s) => ({
        id: s.id,
        providerId: s.providerId,
        providerCode: s.provider.providerCode,
        providerName: s.provider.name,
        subscriptionStatus: s.status.toLowerCase(),
        paymentStatus:
          s.payments[0]?.status === "SUCCESS"
            ? "succeeded"
            : s.payments[0]?.status === "FAILED"
            ? "failed"
            : "pending",
        amount: Number(s.payments[0]?.amount ?? 999),
        currency: "INR",
        quotaGranted: s.quota,
        paymentReference: s.payments[0]?.transactionReference || s.id,
        subscribedAt: s.createdAt.toISOString(),
        activatedAt: s.status === "ACTIVE" ? s.updatedAt.toISOString() : null,
        webhookEventId: s.payments[0]?.webhookEvents[0]?.eventId ?? null,
      })),
      paymentEvents: webhookEvents.map((e) => ({
        id: e.id,
        eventId: e.eventId,
        paymentReference: e.payment?.transactionReference || "—",
        providerId: e.payment?.providerId || "",
        providerName: e.payment?.provider.name || "Unknown",
        eventType: e.eventType,
        status: e.processingStatus.toLowerCase(),
        message: !e.signatureValid
          ? "Invalid signature"
          : e.processingStatus === "PROCESSED"
          ? e.eventType === "payment.failed"
            ? "Payment failed; quota unchanged"
            : "Payment confirmed; quota reset to 10"
          : e.processingStatus === "DUPLICATE"
          ? "Duplicate webhook ignored idempotently"
          : e.processingStatus === "REJECTED"
          ? "Webhook rejected"
          : e.processingStatus === "FAILED"
          ? "Webhook processing failed"
          : "Webhook received",
        createdAt: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
