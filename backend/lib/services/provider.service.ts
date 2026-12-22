import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { currentQuotaPeriod } from "@/lib/services/distribution.service";

export async function listProvidersWithQuota() {
  const { month, year } = currentQuotaPeriod();

  const providers = await prisma.provider.findMany({
    orderBy: { providerCode: "asc" },
    include: {
      services: { include: { service: true } },
      quotas: {
        where: { month, year },
      },
      assignments: {
        orderBy: { assignedAt: "desc" },
        take: 1,
        select: { assignedAt: true },
      },
    },
  });

  return providers.map((p) => {
    const quota = p.quotas[0];
    const monthlyQuota = quota?.quotaLimit ?? p.monthlyQuota;
    const leadsReceived = quota?.allocatedCount ?? 0;
    const remainingQuota = Math.max(0, monthlyQuota - leadsReceived);
    const utilizationPercent =
      monthlyQuota > 0 ? Math.min(100, Math.round((leadsReceived / monthlyQuota) * 100)) : 0;

    return {
      id: p.id,
      providerCode: p.providerCode,
      name: p.name,
      email: p.email,
      phone: p.phone,
      servicesOffered: p.services.map((ps) => ps.service.name),
      isActive: p.isActive,
      monthlyQuota,
      leadsReceived,
      remainingQuota,
      utilizationPercent,
      subscriptionStatus: p.subscriptionStatus.toLowerCase(),
      lastAssignedAt: p.assignments[0]?.assignedAt.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  });
}

export async function listProvidersWithLeads() {
  const [providers, assignments] = await Promise.all([
    listProvidersWithQuota(),
    prisma.leadAssignment.findMany({
      orderBy: { assignedAt: "desc" },
      include: {
        lead: { include: { service: true } },
      },
    }),
  ]);

  const assignmentsByProvider = new Map<string, typeof assignments>();
  for (const assignment of assignments) {
    const list = assignmentsByProvider.get(assignment.providerId) ?? [];
    list.push(assignment);
    assignmentsByProvider.set(assignment.providerId, list);
  }

  return providers.map((provider) => ({
    ...provider,
    leads: (assignmentsByProvider.get(provider.id) ?? []).map((assignment) => ({
      allocationId: assignment.id,
      leadId: assignment.leadId,
      leadCode: assignment.lead.leadCode,
      customerName: assignment.lead.customerName,
      mobileNumber: assignment.lead.mobileNumber,
      city: assignment.lead.city,
      serviceType: assignment.lead.service.name,
      description: assignment.lead.description,
      assignedAt: assignment.assignedAt.toISOString(),
    })),
  }));
}

export async function getProviderDetail(providerId: string) {
  const { month, year } = currentQuotaPeriod();

  const p = await prisma.provider.findUnique({
    where: { id: providerId },
    include: {
      services: { include: { service: true } },
      quotas: { where: { month, year } },
      assignments: {
        orderBy: { assignedAt: "desc" },
        include: {
          lead: { include: { service: true } },
          notifications: true,
        },
      },
      subscriptions: {
        orderBy: { createdAt: "desc" },
        include: {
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
      },
    },
  });

  if (!p) {
    throw new AppError("Provider not found", 404, "NOT_FOUND");
  }

  const quota = p.quotas[0];
  const monthlyQuota = quota?.quotaLimit ?? p.monthlyQuota;
  const leadsReceived = quota?.allocatedCount ?? 0;
  const remainingQuota = Math.max(0, monthlyQuota - leadsReceived);
  const utilizationPercent =
    monthlyQuota > 0 ? Math.min(100, Math.round((leadsReceived / monthlyQuota) * 100)) : 0;

  const quotaHistory = await prisma.providerQuota.findMany({
    where: { providerId },
    orderBy: [{ year: "desc" }, { month: "desc" }],
    take: 6,
  });

  return {
    id: p.id,
    providerCode: p.providerCode,
    name: p.name,
    email: p.email,
    phone: p.phone,
    servicesOffered: p.services.map((ps) => ps.service.name),
    isActive: p.isActive,
    monthlyQuota,
    leadsReceived,
    remainingQuota,
    utilizationPercent,
    subscriptionStatus: p.subscriptionStatus.toLowerCase(),
    lastAssignedAt: p.assignments[0]?.assignedAt.toISOString() || null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    quotaHistory: quotaHistory
      .map((q) => ({
        month: q.month,
        year: q.year,
        allocatedCount: q.allocatedCount,
        quotaLimit: q.quotaLimit,
        utilizationPercent:
          q.quotaLimit > 0 ? Math.min(100, Math.round((q.allocatedCount / q.quotaLimit) * 100)) : 0,
      }))
      .reverse(),
    leads: p.assignments.map((a) => ({
      allocationId: a.id,
      leadId: a.leadId,
      customerName: a.lead.customerName,
      mobileNumber: a.lead.mobileNumber,
      city: a.lead.city,
      serviceType: a.lead.service.name,
      description: a.lead.description,
      allocationStatus: a.lead.status === "DISTRIBUTED" ? "allocated" : "pending_allocation",
      assignedAt: a.assignedAt.toISOString(),
      notificationStatus: (a.notifications[0]?.status || "PENDING").toLowerCase(),
    })),
    subscriptions: p.subscriptions.map((s) => ({
      id: s.id,
      providerId: s.providerId,
      providerCode: p.providerCode,
      providerName: p.name,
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
  };
}

export async function setProviderActive(providerId: string, isActive: boolean) {
  const existing = await prisma.provider.findUnique({ where: { id: providerId } });
  if (!existing) {
    throw new AppError("Provider not found", 404, "NOT_FOUND");
  }

  const updated = await prisma.provider.update({
    where: { id: providerId },
    data: { isActive },
  });

  await prisma.auditLog.create({
    data: {
      action: isActive ? "PROVIDER_ACTIVATED" : "PROVIDER_DEACTIVATED",
      entityType: "Provider",
      entityId: updated.id,
      details: { providerCode: updated.providerCode, isActive },
    },
  });

  return {
    id: updated.id,
    providerCode: updated.providerCode,
    name: updated.name,
    isActive: updated.isActive,
    message: `${updated.name} is now ${isActive ? "active" : "inactive"}.`,
  };
}
