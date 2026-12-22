import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { listNotifications } from "@/lib/services/notification.service";

export async function GET() {
  try {
    await requireAuth();
    const notifications = await listNotifications();
    return ok({ notifications });
  } catch (err) {
    return handleApiError(err);
  }
}
