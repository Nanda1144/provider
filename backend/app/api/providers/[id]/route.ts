import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { AppError, handleApiError, ok } from "@/lib/errors";
import { getProviderDetail, setProviderActive } from "@/lib/services/provider.service";
import { broadcastEvent } from "@/lib/services/event.service";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth();
    const { id } = await context.params;
    const detail = await getProviderDetail(id);
    return ok(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth("admin");
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body.isActive !== "boolean") {
      throw new AppError("isActive boolean is required", 400, "VALIDATION_ERROR");
    }

    const result = await setProviderActive(id, body.isActive);

    broadcastEvent({
      type: "PROVIDER_UPDATED",
      data: {
        providerId: result.id,
        providerName: result.name,
        isActive: result.isActive,
        message: result.message,
      },
    });

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
