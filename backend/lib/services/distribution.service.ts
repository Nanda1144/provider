import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { broadcastEvent } from "@/lib/services/event.service";

interface AllocationRule {
  mandatory: string[];
  pool: string[];
  requiredFromPool: number;
}

/**
 * Business rules from the assessment PDF. Rules are keyed by the stable service
 * name; provider codes are stable seed identifiers.
 */
const ALLOCATION_RULES: Record<string, AllocationRule> = {
  "Service 1": {
    mandatory: ["PROV-001"],
    pool: ["PROV-002", "PROV-003", "PROV-004"],
    requiredFromPool: 2,
  },
  "Service 2": {
    mandatory: ["PROV-005"],
    pool: ["PROV-006", "PROV-007", "PROV-008"],
    requiredFromPool: 2,
  },
  "Service 3": {
    mandatory: ["PROV-001", "PROV-004"],
    pool: ["PROV-002", "PROV-003", "PROV-005", "PROV-006", "PROV-007", "PROV-008"],
    requiredFromPool: 1,
  },
};

const MAX_TX_RETRIES = 6;
const ALLOCATION_ADVISORY_LOCK = "prowider:allocation";

class RetryableTransactionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableTransactionError";
  }
}

function isRetryableTxError(err: unknown): boolean {
  if (err instanceof RetryableTransactionError) return true;
  const e = err as { code?: string; meta?: { code?: string }; message?: string };
  if (e?.code === "P2034" || e?.code === "P2028") return true;
  if (e?.meta?.code === "40001" || e?.meta?.code === "40P01") return true;
  if (typeof e?.message === "string" && (e.message.includes("40001") || e.message.includes("40P01"))) {
    return true;
  }
  return false;
}

async function runWithRetry<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await runSerializedAllocation(() =>
        prisma.$transaction(fn, {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 30000,
          timeout: 60000,
        })
      );
    } catch (err: unknown) {
      if (isRetryableTxError(err) && attempt < MAX_TX_RETRIES) {
        attempt += 1;
        const jitter = Math.floor(Math.random() * 60);
        await new Promise((r) => setTimeout(r, 60 * attempt + jitter));
        continue;
      }
      throw err;
    }
  }
}

let allocationQueueTail: Promise<void> = Promise.resolve();

/**
 * In-process queue that prevents many simultaneous requests from occupying
 * every pool connection while waiting on the database advisory lock. The
 * PostgreSQL advisory lock remains the cross-process correctness boundary.
 */
export function runSerializedAllocation<T>(task: () => Promise<T>): Promise<T> {
  const result = allocationQueueTail.then(task, task);
  allocationQueueTail = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

/** Quota periods are evaluated in UTC to avoid server-timezone dependent behaviour. */
export function currentQuotaPeriod(now = new Date()): { month: number; year: number } {
  return { month: now.getUTCMonth() + 1, year: now.getUTCFullYear() };
}

interface CandidateProvider {
  id: string;
  providerCode: string;
  name: string;
  isActive: boolean;
}

interface LockedQuota {
  providerId: string;
  allocatedCount: number;
  quotaLimit: number;
}

interface AllocationFailure {
  reason: string;
  missingMandatoryProvider: string | null;
}

export async function distributeLeadById(
  leadId: string,
  options?: { simulateNotificationFailure?: boolean }
) {
  const now = new Date();
  const { month, year } = currentQuotaPeriod(now);

  const initialLead = await prisma.lead.findUnique({
    where: { id: leadId },
    include: { service: true },
  });

  if (!initialLead) {
    throw new AppError("Lead not found", 404, "NOT_FOUND");
  }

  const rule = ALLOCATION_RULES[initialLead.service.name];
  if (!rule) {
    throw new AppError(
      `No allocation rules configured for ${initialLead.service.name}`,
      500,
      "ALLOCATION_RULE_MISSING"
    );
  }

  const candidateCodes = Array.from(new Set([...rule.mandatory, ...rule.pool]));

  const txResult = await runWithRetry(async (tx) => {
    // Serialize allocation decisions across all services. This is the primary
    // guard for rotation fairness and quota reservation under simultaneous
    // requests. It also coordinates with subscription quota resets.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${ALLOCATION_ADVISORY_LOCK}))::text AS lock`;

    const lead = await tx.lead.findUnique({
      where: { id: leadId },
      include: { service: true },
    });
    if (!lead) {
      throw new AppError("Lead not found", 404, "NOT_FOUND");
    }

    if (lead.status === "DISTRIBUTED") {
      const existingAssignments = await tx.leadAssignment.findMany({
        where: { leadId: lead.id },
        include: { provider: true },
      });
      await tx.pendingAllocation.updateMany({
        where: { leadId: lead.id, status: "PENDING" },
        data: { status: "RESOLVED", resolvedAt: now, lastAttemptAt: now },
      });
      return {
        status: "DISTRIBUTED" as const,
        lead,
        assignedProviders: existingAssignments.map((a) => a.provider),
        failureReason: null as string | null,
        pendingAllocationId: null as string | null,
      };
    }

    const candidateProviders = await tx.provider.findMany({
      where: { providerCode: { in: candidateCodes } },
      include: { services: true },
    });
    const providerByCode = new Map(candidateProviders.map((p) => [p.providerCode, p]));

    // Make sure the monthly ledger rows exist, then lock them in a deterministic
    // order (provider id) to prevent concurrent quota reservations.
    await tx.providerQuota.createMany({
      data: candidateProviders.map((p) => ({
        providerId: p.id,
        month,
        year,
        allocatedCount: 0,
        quotaLimit: p.monthlyQuota,
      })),
      skipDuplicates: true,
    });

    if (candidateProviders.length > 0) {
      await tx.$queryRaw`
        SELECT id
        FROM provider_quotas
        WHERE month = ${month}
          AND year = ${year}
          AND provider_id IN (${Prisma.join(candidateProviders.map((p) => p.id))})
        ORDER BY provider_id
        FOR UPDATE
      `;
    }

    const quotaRows = await tx.providerQuota.findMany({
      where: {
        month,
        year,
        providerId: { in: candidateProviders.map((p) => p.id) },
      },
    });
    const quotaByProvider = new Map<string, LockedQuota>(
      quotaRows.map((q) => [
        q.providerId,
        { providerId: q.providerId, allocatedCount: q.allocatedCount, quotaLimit: q.quotaLimit },
      ])
    );

    const eligibility = (code: string) => {
      const provider = providerByCode.get(code);
      if (!provider) {
        return { ok: false as const, provider: null, reason: "not_found" };
      }
      if (!provider.isActive) {
        return { ok: false as const, provider, reason: "inactive" };
      }
      const offersService = provider.services.some((ps) => ps.serviceId === lead.serviceId);
      if (!offersService) {
        return { ok: false as const, provider, reason: "service_not_offered" };
      }
      const quota = quotaByProvider.get(provider.id);
      if (!quota) {
        return { ok: false as const, provider, reason: "quota_missing" };
      }
      if (quota.allocatedCount >= quota.quotaLimit) {
        return { ok: false as const, provider, reason: "quota_exhausted" };
      }
      return { ok: true as const, provider, reason: null };
    };

    const failureReasonFor = (
      code: string,
      result: ReturnType<typeof eligibility>
    ): string => {
      const name = result.provider?.name ?? code;
      switch (result.reason) {
        case "inactive":
          return `Mandatory provider ${name} is inactive`;
        case "quota_exhausted":
          return `Mandatory provider ${name} has exhausted the monthly quota`;
        case "service_not_offered":
          return `Mandatory provider ${name} does not offer ${lead.service?.name ?? "this service"}`;
        case "quota_missing":
          return `Monthly quota record missing for mandatory provider ${name}`;
        default:
          return `Mandatory provider ${code} not found`;
      }
    };

    const markPending = async (
      failure: AllocationFailure
    ): Promise<{
      status: "PENDING";
      lead: typeof lead;
      assignedProviders: never[];
      failureReason: string;
      pendingAllocationId: string;
    }> => {
      const pending = await tx.pendingAllocation.upsert({
        where: { leadId: lead.id },
        update: {
          reason: failure.reason,
          status: "PENDING",
          attempts: { increment: 1 },
          lastAttemptAt: now,
          resolvedAt: null,
        },
        create: {
          leadId: lead.id,
          reason: failure.reason,
          status: "PENDING",
          attempts: 1,
          lastAttemptAt: now,
        },
      });

      const updatedLead = await tx.lead.update({
        where: { id: lead.id },
        data: {
          status: "PENDING",
          failureReason: failure.reason,
          missingMandatoryProvider: failure.missingMandatoryProvider,
        },
        include: { service: true },
      });

      await tx.auditLog.create({
        data: {
          action: "ALLOCATION_FAILURE",
          entityType: "Lead",
          entityId: lead.id,
          details: {
            reason: failure.reason,
            missingMandatoryProvider: failure.missingMandatoryProvider,
            pendingAllocationId: pending.id,
          },
        },
      });

      return {
        status: "PENDING" as const,
        lead: updatedLead,
        assignedProviders: [] as never[],
        failureReason: failure.reason,
        pendingAllocationId: pending.id,
      };
    };

    // 1) Mandatory providers must be eligible. No substitutions are allowed.
    const selectedProviders: CandidateProvider[] = [];
    for (const code of rule.mandatory) {
      const result = eligibility(code);
      if (!result.ok) {
        return await markPending({
          reason: failureReasonFor(code, result),
          missingMandatoryProvider: result.provider?.name ?? code,
        });
      }
      selectedProviders.push(result.provider);
    }

    // 2) Fair rotation for the remaining slots.
    await tx.allocationRotation.upsert({
      where: { serviceId: lead.serviceId },
      update: {},
      create: { serviceId: lead.serviceId },
    });
    const lockedRotation = await tx.$queryRaw<{ rotation_position: number }[]>`
      SELECT rotation_position
      FROM allocation_rotations
      WHERE service_id = ${lead.serviceId}
      FOR UPDATE
    `;
    const poolLen = rule.pool.length;
    let cursor = (lockedRotation[0]?.rotation_position ?? 0) % poolLen;
    let scanned = 0;
    let pickedFromPool = 0;

    while (scanned < poolLen && pickedFromPool < rule.requiredFromPool) {
      const index = cursor % poolLen;
      cursor += 1;
      scanned += 1;
      const code = rule.pool[index];
      if (selectedProviders.some((p) => p.providerCode === code)) {
        continue;
      }
      const result = eligibility(code);
      if (!result.ok) {
        continue;
      }
      selectedProviders.push(result.provider);
      pickedFromPool += 1;
    }
    const position = cursor % poolLen;

    if (selectedProviders.length !== 3 || pickedFromPool !== rule.requiredFromPool) {
      return await markPending({
        reason: `Insufficient eligible providers for ${lead.service.name}: needed 3 assignments, found ${selectedProviders.length} eligible provider(s)`,
        missingMandatoryProvider: null,
      });
    }

    // 3) Reserve quota atomically, in deterministic provider order.
    const selectedSorted = [...selectedProviders].sort((a, b) => a.id.localeCompare(b.id));
    for (const provider of selectedSorted) {
      const updated = await tx.$executeRaw`
        UPDATE provider_quotas
        SET allocated_count = allocated_count + 1,
            updated_at = NOW()
        WHERE provider_id = ${provider.id}
          AND month = ${month}
          AND year = ${year}
          AND allocated_count < quota_limit
      `;
      if (updated !== 1) {
        throw new RetryableTransactionError(
          `Quota reservation conflict for provider ${provider.providerCode}`
        );
      }
    }

    // 4) Persist rotation state (only after a successful allocation).
    const lastSelected = selectedProviders[selectedProviders.length - 1];
    await tx.allocationRotation.update({
      where: { serviceId: lead.serviceId },
      data: {
        rotationPosition: position,
        lastSelectedProviderId: lastSelected.id,
      },
    });

    // 5) Create exactly three assignments. The unique (lead_id, provider_id)
    //    constraint is the final database-level duplicate guard.
    await tx.leadAssignment.createMany({
      data: selectedProviders.map((p) => ({
        leadId: lead.id,
        providerId: p.id,
        status: "ASSIGNED",
      })),
    });

    const createdAssignments = await tx.leadAssignment.findMany({
      where: { leadId: lead.id },
      orderBy: { createdAt: "asc" },
    });

    // 6) Notification records. Delivery is simulated; failures are persisted so
    //    they can be retried without recreating assignments.
    const failedProviderId = options?.simulateNotificationFailure
      ? selectedProviders[0].id
      : null;

    await tx.notification.createMany({
      data: createdAssignments.map((a) => {
        const failed = failedProviderId === a.providerId;
        return {
          leadAssignmentId: a.id,
          providerId: a.providerId,
          status: failed ? "FAILED" : "SENT",
          failureReason: failed ? "Simulated SMTP delivery timeout" : null,
          retryCount: 0,
          lastAttemptAt: now,
        };
      }),
    });

    const updatedLead = await tx.lead.update({
      where: { id: lead.id },
      data: {
        status: "DISTRIBUTED",
        failureReason: null,
        missingMandatoryProvider: null,
      },
    });

    // 7) Close any recovery record for this lead.
    await tx.pendingAllocation.updateMany({
      where: { leadId: lead.id, status: "PENDING" },
      data: {
        status: "RESOLVED",
        resolvedAt: now,
        lastAttemptAt: now,
        attempts: { increment: 1 },
      },
    });

    await tx.auditLog.create({
      data: {
        action: "LEAD_ALLOCATION",
        entityType: "Lead",
        entityId: lead.id,
        details: {
          service: lead.service.name,
          providerIds: selectedProviders.map((p) => p.id),
          providerCodes: selectedProviders.map((p) => p.providerCode),
          providerNames: selectedProviders.map((p) => p.name),
          rotationPosition: position,
        },
      },
    });

    return {
      status: "DISTRIBUTED" as const,
      lead: updatedLead,
      assignedProviders: selectedProviders,
      failureReason: null as string | null,
      pendingAllocationId: null as string | null,
    };
  });

  // Broadcast only after the database transaction commits.
  if (txResult.status === "DISTRIBUTED") {
    broadcastEvent({
      type: "LEAD_DISTRIBUTED",
      data: {
        leadId: txResult.lead.id,
        leadCode: txResult.lead.leadCode,
        providerIds: txResult.assignedProviders.map((p) => p.id),
        providerNames: txResult.assignedProviders.map((p) => p.name),
        message: `Lead ${txResult.lead.leadCode} distributed to ${txResult.assignedProviders
          .map((p) => p.name)
          .join(", ")}`,
      },
    });
    broadcastEvent({
      type: "PROVIDER_QUOTA_CHANGED",
      data: {
        providerIds: txResult.assignedProviders.map((p) => p.id),
      },
    });
  } else {
    broadcastEvent({
      type: "ALLOCATION_PENDING",
      data: {
        leadId: txResult.lead.id,
        leadCode: txResult.lead.leadCode,
        pendingAllocationId: txResult.pendingAllocationId,
        message: `Lead ${txResult.lead.leadCode} pending: ${txResult.failureReason}`,
      },
    });
  }

  return txResult;
}
