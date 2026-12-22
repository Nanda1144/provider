import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { AppError, handleApiError, ok } from "@/lib/errors";
import { distributeLeadById } from "@/lib/services/distribution.service";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth("admin");
    const { id } = await context.params;

    // Accept either the pending allocation id (preferred) or the lead id.
    const pending = await prisma.pendingAllocation.findFirst({
      where: { OR: [{ id }, { leadId: id }] },
    });

    const result = await distributeLeadById(pending?.leadId ?? id);
    if (result.status !== "DISTRIBUTED") {
      throw new AppError(
        result.failureReason || "Still unable to allocate lead to 3 providers",
        422,
        "ALLOCATION_PENDING"
      );
    }

    return ok({
      status: "allocated",
      leadId: result.lead.id,
      leadCode: result.lead.leadCode,
      pendingAllocationId: pending?.id ?? null,
      assignedProviders: result.assignedProviders.map((p) => p.name),
      message: `Lead ${result.lead.leadCode} allocated to ${result.assignedProviders
        .map((p) => p.name)
        .join(", ")}`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
