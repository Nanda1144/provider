import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { distributeLeadById, runSerializedAllocation } from "@/lib/services/distribution.service";
import { broadcastEvent } from "@/lib/services/event.service";

const ALLOCATION_ADVISORY_LOCK = "prowider:allocation";
const LEAD_CODE_ATTEMPTS = 5;

function isLeadCodeConflict(err: unknown): boolean {
  const prismaErr = err as { code?: string; meta?: { target?: unknown } };
  if (prismaErr?.code !== "P2002") return false;
  const target = JSON.stringify(prismaErr.meta?.target ?? "").toLowerCase();
  return target.includes("lead_code") || target.includes("leadcode");
}

export async function createAndDistributeLead(
  input: {
    customerName: string;
    mobileNumber: string;
    city: string;
    serviceId?: string;
    serviceType?: string;
    description: string;
  },
  options?: { simulateNotificationFailure?: boolean }
) {
  const service = input.serviceId
    ? await prisma.service.findUnique({ where: { id: input.serviceId } })
    : await prisma.service.findUnique({ where: { name: input.serviceType || "" } });

  if (!service || !service.isActive) {
    throw new AppError("Requested service does not exist or is inactive", 400, "INVALID_SERVICE");
  }

  let lead: Awaited<ReturnType<typeof prisma.lead.create>> | null = null;
  for (let attempt = 0; attempt < LEAD_CODE_ATTEMPTS; attempt += 1) {
    const leadCode = `LD-${Date.now().toString().slice(-5)}-${crypto
      .randomBytes(4)
      .toString("hex")
      .toUpperCase()}`;

    try {
      const leadId = crypto.randomUUID();
      const [created] = await prisma.$transaction([
        prisma.lead.create({
          data: {
            id: leadId,
            leadCode,
            customerName: input.customerName,
            mobileNumber: input.mobileNumber,
            city: input.city,
            serviceId: service.id,
            description: input.description,
            status: "PENDING",
          },
        }),
        prisma.auditLog.create({
          data: {
            action: "LEAD_SUBMISSION",
            entityType: "Lead",
            entityId: leadId,
            details: { mobileNumber: input.mobileNumber, serviceName: service.name },
          },
        }),
      ]);
      lead = created;
      break;
    } catch (err: unknown) {
      if (isLeadCodeConflict(err) && attempt < LEAD_CODE_ATTEMPTS - 1) {
        continue;
      }
      const prismaErr = err as { code?: string };
      if (prismaErr?.code === "P2002") {
        throw new AppError(
          `An enquiry for ${service.name} with mobile number ${input.mobileNumber} already exists. Different services are permitted.`,
          409,
          "DUPLICATE_ENQUIRY"
        );
      }
      throw err;
    }
  }

  if (!lead) {
    throw new AppError("Unable to generate a unique lead code", 500, "INTERNAL_ERROR");
  }

  broadcastEvent({
    type: "LEAD_SUBMITTED",
    data: { leadId: lead.id, serviceId: service.id },
  });

  let distribution: Awaited<ReturnType<typeof distributeLeadById>>;
  try {
    distribution = await distributeLeadById(lead.id, options);
  } catch (err) {
    // Keep the lead recoverable even if the allocation engine hits an
    // unexpected infrastructure error. The same advisory lock as allocation
    // prevents this recovery write from overwriting a concurrent successful retry.
    const reason = err instanceof Error ? err.message : "Unexpected allocation error";
    const now = new Date();
    await runSerializedAllocation(() =>
      prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${ALLOCATION_ADVISORY_LOCK}))::text AS lock`;
          const current = await tx.lead.findUnique({ where: { id: lead.id } });
          if (current?.status === "DISTRIBUTED") {
            return;
          }
          await tx.pendingAllocation.upsert({
            where: { leadId: lead.id },
            update: {
              reason,
              status: "PENDING",
              attempts: { increment: 1 },
              lastAttemptAt: now,
              resolvedAt: null,
            },
            create: {
              leadId: lead.id,
              reason,
              status: "PENDING",
              attempts: 1,
              lastAttemptAt: now,
            },
          });
          await tx.lead.update({
            where: { id: lead.id },
            data: { status: "PENDING", failureReason: reason, missingMandatoryProvider: null },
          });
        },
        { maxWait: 30000, timeout: 60000 }
      )
    );
    throw err;
  }

  const fullLead = await prisma.lead.findUnique({
    where: { id: lead.id },
    include: {
      service: true,
      assignments: { include: { provider: true } },
      pendingAllocation: true,
    },
  });

  return {
    lead: fullLead
      ? {
          id: fullLead.id,
          leadCode: fullLead.leadCode,
          customerName: fullLead.customerName,
          mobileNumber: fullLead.mobileNumber,
          city: fullLead.city,
          serviceType: fullLead.service.name,
          description: fullLead.description,
          allocationStatus:
            fullLead.status === "DISTRIBUTED" ? "allocated" : "pending_allocation",
          failureReason: fullLead.failureReason,
          pendingAllocationId: fullLead.pendingAllocation?.id ?? null,
          allocationAttempts: fullLead.pendingAllocation?.attempts ?? 0,
          assignedProviders: fullLead.assignments.map((a) => ({
            providerId: a.providerId,
            providerCode: a.provider.providerCode,
            providerName: a.provider.name,
            assignedAt: a.assignedAt.toISOString(),
          })),
          createdAt: fullLead.createdAt.toISOString(),
          updatedAt: fullLead.updatedAt.toISOString(),
        }
      : null,
    distributionStatus: distribution.status === "DISTRIBUTED" ? "allocated" : "pending_allocation",
    failureReason: distribution.failureReason,
  };
}

export async function queryLeads(params: {
  search?: string;
  service?: string;
  serviceId?: string;
  providerId?: string;
  date?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(50, Math.max(1, params.limit || 10));

  const where: Prisma.LeadWhereInput = {};

  if (params.search) {
    where.OR = [
      { customerName: { contains: params.search, mode: "insensitive" } },
      { mobileNumber: { contains: params.search, mode: "insensitive" } },
      { leadCode: { contains: params.search, mode: "insensitive" } },
    ];
  }

  if (params.serviceId && params.serviceId !== "all") {
    where.serviceId = params.serviceId;
  } else if (params.service && params.service !== "all") {
    where.service = { name: params.service };
  }

  if (params.providerId && params.providerId !== "all") {
    where.assignments = { some: { providerId: params.providerId } };
  }

  if (params.date) {
    const start = new Date(`${params.date}T00:00:00.000Z`);
    const end = new Date(`${params.date}T23:59:59.999Z`);
    if (!Number.isNaN(start.getTime())) {
      where.createdAt = { gte: start, lte: end };
    }
  }

  const total = await prisma.lead.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);

  const leads = await prisma.lead.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (safePage - 1) * limit,
    take: limit,
    include: {
      service: true,
      assignments: { include: { provider: true } },
      pendingAllocation: true,
    },
  });

  return {
    leads: leads.map((l) => ({
      id: l.id,
      leadCode: l.leadCode,
      customerName: l.customerName,
      mobileNumber: l.mobileNumber,
      city: l.city,
      serviceType: l.service.name,
      description: l.description,
      allocationStatus: l.status === "DISTRIBUTED" ? "allocated" : "pending_allocation",
      failureReason: l.failureReason,
      pendingAllocationId: l.pendingAllocation?.id ?? null,
      allocationAttempts: l.pendingAllocation?.attempts ?? 0,
      assignedProviders: l.assignments.map((a) => ({
        providerId: a.providerId,
        providerCode: a.provider.providerCode,
        providerName: a.provider.name,
        assignedAt: a.assignedAt.toISOString(),
      })),
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
    })),
    pagination: {
      page: safePage,
      limit,
      total,
      totalPages,
    },
  };
}
