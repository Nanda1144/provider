import crypto from "crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, signWebhookPayload } from "@/lib/auth";
import { AppError, handleApiError, ok } from "@/lib/errors";
import { createSubscriptionRequest } from "@/lib/services/subscription.service";
import { processPaymentWebhook } from "@/lib/services/payment.service";

export async function POST(request: NextRequest) {
  try {
    await requireAuth("admin");
    const body = await request.json().catch(() => ({}));
    const providerCode = String(body?.providerCode || "PROV-002");

    const provider = await prisma.provider.findUnique({ where: { providerCode } });
    if (!provider) {
      throw new AppError("Provider not found", 404, "NOT_FOUND");
    }

    const pendingPayment = await prisma.payment.findFirst({
      where: { providerId: provider.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    });

    let txRef = pendingPayment?.transactionReference;
    if (!txRef) {
      const sub = await createSubscriptionRequest(provider.id);
      txRef = sub.transactionReference;
    }

    const eventId = `evt_fail_${crypto.randomBytes(5).toString("hex")}`;
    const rawBody = JSON.stringify({
      eventId,
      paymentReference: txRef,
      status: "failed",
      reason: "Simulated card declined by issuer",
    });
    const sig = `sha256=${signWebhookPayload(rawBody)}`;
    const webhookResponse = await processPaymentWebhook(rawBody, sig);

    return ok({
      eventId,
      paymentReference: txRef,
      webhookStatus: 200,
      webhookResponse,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
