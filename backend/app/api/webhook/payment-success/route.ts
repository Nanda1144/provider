import { NextRequest } from "next/server";
import { handleApiError, ok } from "@/lib/errors";
import { processPaymentWebhook } from "@/lib/services/payment.service";

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-webhook-signature");
    const result = await processPaymentWebhook(rawBody, signature);
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
