import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";

export async function GET() {
  try {
    await requireAuth();
    const pending = await prisma.pendingAllocation.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "desc" },
      include: { lead: { include: { service: true } } },
    });

    return ok({
      pendingAllocations: pending.map((pa) => ({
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
    });
  } catch (err) {
    return handleApiError(err);
  }
}
