import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { listProvidersWithQuota } from "@/lib/services/provider.service";

export async function GET() {
  try {
    await requireAuth("admin");
    const providers = await listProvidersWithQuota();
    return ok({
      quotas: providers.map((p) => ({
        providerCode: p.providerCode,
        name: p.name,
        servicesOffered: p.servicesOffered,
        isActive: p.isActive,
        monthlyQuota: p.monthlyQuota,
        leadsReceived: p.leadsReceived,
        remainingQuota: p.remainingQuota,
        utilizationPercent: p.utilizationPercent,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
