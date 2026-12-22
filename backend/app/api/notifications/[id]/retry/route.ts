import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { dispatchNotification } from "@/lib/services/notification.service";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth("admin");
    const { id } = await context.params;
    const updated = await dispatchNotification(id);
    return ok({
      notification: updated,
      message:
        updated.status === "SENT"
          ? "Notification delivered successfully"
          : `Notification retry recorded status: ${updated.status}`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
