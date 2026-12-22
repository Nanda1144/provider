import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";
import { subscribeSchema } from "@/lib/validation/schemas";
import { createSubscriptionRequest } from "@/lib/services/subscription.service";

export async function POST(request: NextRequest) {
  try {
    await requireAuth();
    const body = await request.json().catch(() => null);
    const { providerId } = subscribeSchema.parse(body);
    const result = await createSubscriptionRequest(providerId);
    return ok(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
