import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { requireAuth, signWebhookPayload } from "@/lib/auth";
import { AppError, handleApiError, ok } from "@/lib/errors";
import { createSubscriptionRequest } from "@/lib/services/subscription.service";
import { processPaymentWebhook } from "@/lib/services/payment.service";

export async function POST() {
  try {
    await requireAuth("admin");

    let lastSuccess = await prisma.webhookEvent.findFirst({
      where: { eventType: "payment.success", processingStatus: "PROCESSED" },
      orderBy: { createdAt: "desc" },
      include: { payment: true },
    });

    if (!lastSuccess || !lastSuccess.payment) {
      const provider = await prisma.provider.findUnique({
        where: { providerCode: "PROV-001" },
      });
      if (!provider) throw new AppError("Provider not found", 404, "NOT_FOUND");

      const sub = await createSubscriptionRequest(provider.id);
      const firstEventId = `evt_dup_${crypto.randomBytes(4).toString("hex")}`;
      const firstBody = JSON.stringify({
        eventId: firstEventId,
        paymentReference: sub.transactionReference,
        status: "succeeded",
      });
      await processPaymentWebhook(firstBody, `sha256=${signWebhookPayload(firstBody)}`);
      lastSuccess = await prisma.webhookEvent.findUnique({
        where: { eventId: firstEventId },
        include: { payment: true },
      });
    }

    if (!lastSuccess || !lastSuccess.payment) {
      throw new AppError("Unable to locate processed event", 500, "INTERNAL_ERROR");
    }

    const replayBody = JSON.stringify({
      eventId: lastSuccess.eventId,
      paymentReference: lastSuccess.payment.transactionReference,
      status: "succeeded",
    });

    const webhookResponse = await processPaymentWebhook(
      replayBody,
      `sha256=${signWebhookPayload(replayBody)}`
    );

    const duplicate = Boolean(
      webhookResponse && typeof webhookResponse === "object" && "duplicate" in webhookResponse
        ? (webhookResponse as { duplicate?: boolean }).duplicate
        : false
    );

    return ok({
      replayedEventId: lastSuccess.eventId,
      httpStatus: 200,
      rejectedDuplicate: duplicate,
      duplicateIgnored: duplicate,
      webhookResponse,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
