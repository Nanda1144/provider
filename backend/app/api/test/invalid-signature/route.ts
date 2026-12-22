import crypto from "crypto";
import { requireAuth } from "@/lib/auth";
import { AppError, handleApiError, ok } from "@/lib/errors";
import { processPaymentWebhook } from "@/lib/services/payment.service";

export async function POST() {
  try {
    await requireAuth("admin");

    const rawBody = JSON.stringify({
      eventId: `evt_bad_${crypto.randomBytes(4).toString("hex")}`,
      paymentReference: "PAY-FAKE-0000",
      status: "succeeded",
    });

    let rejectedInvalidSignature = false;
    let httpStatus = 200;
    let webhookResponse: unknown = null;

    try {
      webhookResponse = await processPaymentWebhook(
        rawBody,
        "sha256=invalid_forged_signature_0000000000000000"
      );
    } catch (err) {
      if (err instanceof AppError && err.status === 401) {
        rejectedInvalidSignature = true;
        httpStatus = 401;
        webhookResponse = { success: false, message: err.message, code: err.code };
      } else {
        throw err;
      }
    }

    return ok({
      httpStatus,
      rejectedInvalidSignature,
      webhookResponse,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
