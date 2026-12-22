import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { listProvidersWithQuota } from "@/lib/services/provider.service";

export async function GET() {
  try {
    await requireAuth();
    const providers = await listProvidersWithQuota();
    return ok({ providers });
  } catch (err) {
    return handleApiError(err);
  }
}
