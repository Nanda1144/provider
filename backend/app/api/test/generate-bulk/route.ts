import crypto from "crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { bulkLeadSchema } from "@/lib/validation/schemas";
import { createAndDistributeLead } from "@/lib/services/lead.service";
import { currentQuotaPeriod } from "@/lib/services/distribution.service";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const SERVICES = ["Service 1", "Service 2", "Service 3"] as const;

export async function POST(request: NextRequest) {
  try {
    await requireAuth("admin");
    const body = await request.json().catch(() => ({}));
    const { count, serviceType: fixedService } = bulkLeadSchema.parse(body);

    const { month, year } = currentQuotaPeriod();
    const quotaBefore = await prisma.providerQuota.findMany({
      where: { month, year },
      select: { providerId: true, allocatedCount: true },
    });
    const beforeByProvider = new Map(
      quotaBefore.map((quota) => [quota.providerId, quota.allocatedCount])
    );

    const batchTag = crypto.randomBytes(2).toString("hex").toUpperCase();
    const mobileBase = crypto.randomInt(1_000_000, 10_000_000);
    const mobiles = Array.from(
      { length: count },
      (_, index) => `8${mobileBase}${String(index).padStart(2, "0")}`
    );

    const results = await Promise.all(
      mobiles.map(async (mobileNumber, index) => {
        const serviceType = fixedService || SERVICES[index % SERVICES.length];
        try {
          const res = await createAndDistributeLead({
            customerName: `Bulk User ${batchTag}-${index + 1}`,
            mobileNumber,
            city: CITIES[index % CITIES.length],
            serviceType,
            description: `Simultaneous bulk test enquiry #${index + 1} (${batchTag}) for ${serviceType}.`,
          });
          return {
            leadId: res.lead?.id ?? null,
            leadCode: res.lead?.leadCode ?? null,
            serviceType,
            status: res.distributionStatus,
            providers: res.lead?.assignedProviders.map((p) => p.providerName) || [],
            failureReason: res.failureReason,
          };
        } catch (err) {
          return {
            leadId: null,
            leadCode: null,
            serviceType,
            status: "failed",
            providers: [] as string[],
            failureReason: err instanceof Error ? err.message : "Unknown error",
          };
        }
      })
    );

    const failedCount = results.filter((r) => r.status === "failed").length;
    const leads = await prisma.lead.findMany({
      where: { mobileNumber: { in: mobiles } },
      include: { assignments: true, pendingAllocation: true },
    });

    const assignments = leads.flatMap((lead) =>
      lead.assignments.map((assignment) => ({
        leadId: lead.id,
        providerId: assignment.providerId,
      }))
    );
    const uniqueLeadKeys = new Set(leads.map((l) => `${l.mobileNumber}|${l.serviceId}`));
    const uniqueAssignmentKeys = new Set(
      assignments.map((a) => `${a.leadId}|${a.providerId}`)
    );

    const allocatedCount = leads.filter((l) => l.status === "DISTRIBUTED").length;
    const pendingCount = leads.filter((l) => l.status === "PENDING").length;

    let partialLeads = 0;
    let pendingWithoutRecovery = 0;
    for (const lead of leads) {
      if (lead.status === "DISTRIBUTED") {
        const distinctProviders = new Set(lead.assignments.map((a) => a.providerId)).size;
        if (
          lead.assignments.length !== 3 ||
          distinctProviders !== 3 ||
          lead.pendingAllocation?.status === "PENDING"
        ) {
          partialLeads += 1;
        }
      } else if (lead.status === "PENDING") {
        if (lead.assignments.length !== 0) {
          partialLeads += 1;
        }
        if (lead.pendingAllocation?.status !== "PENDING") {
          partialLeads += 1;
          pendingWithoutRecovery += 1;
        }
      } else {
        partialLeads += 1;
      }
    }

    const quotas = await prisma.providerQuota.findMany({
      where: { month, year },
      select: { providerId: true, allocatedCount: true, quotaLimit: true },
    });
    const overQuotaProviders = quotas.filter((q) => q.allocatedCount > q.quotaLimit).length;
    const maxOverQuota = quotas.reduce(
      (max, q) => Math.max(max, q.allocatedCount - q.quotaLimit),
      0
    );
    const ledgerMismatches = quotas
      .map((quota) => {
        const quotaDelta = quota.allocatedCount - (beforeByProvider.get(quota.providerId) ?? 0);
        const batchAssignments = assignments.filter(
          (a) => a.providerId === quota.providerId
        ).length;
        return { providerId: quota.providerId, quotaDelta, batchAssignments };
      })
      .filter((entry) => entry.quotaDelta !== entry.batchAssignments);

    const verification = {
      allInvariantsHeld:
        failedCount === 0 &&
        leads.length === count &&
        uniqueLeadKeys.size === count &&
        uniqueAssignmentKeys.size === assignments.length &&
        partialLeads === 0 &&
        pendingWithoutRecovery === 0 &&
        overQuotaProviders === 0 &&
        maxOverQuota === 0 &&
        ledgerMismatches.length === 0 &&
        assignments.length === allocatedCount * 3,
      persistedLeads: leads.length,
      uniqueLeadKeys: uniqueLeadKeys.size,
      duplicateLeadKeys: leads.length - uniqueLeadKeys.size,
      totalAssignments: assignments.length,
      duplicateAssignments: assignments.length - uniqueAssignmentKeys.size,
      partialLeads,
      pendingWithoutRecovery,
      overQuotaProviders,
      maxOverQuota,
      ledgerMismatches,
    };

    return ok({
      batchTag,
      requested: count,
      allocatedCount,
      pendingCount,
      failedCount,
      verification,
      results,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
