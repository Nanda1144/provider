import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/errors";

export async function GET() {
  try {
    await requireAuth();

    const [subscriptions, webhookEvents] = await Promise.all([
      prisma.subscription.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          provider: true,
          payments: {
            orderBy: { createdAt: "desc" },
            include: {
              webhookEvents: {
                orderBy: { createdAt: "desc" },
                take: 1,
                select: { eventId: true },
              },
            },
          },
        },
      }),
      prisma.webhookEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { payment: { include: { provider: true } } },
      }),
    ]);

    return ok({
      subscriptions: subscriptions.map((s) => {
        const payment = s.payments[0];
        return {
          id: s.id,
          providerId: s.providerId,
          providerCode: s.provider.providerCode,
          providerName: s.provider.name,
          subscriptionStatus: s.status.toLowerCase(),
          paymentStatus:
            payment?.status === "SUCCESS"
              ? "succeeded"
              : payment?.status === "FAILED"
              ? "failed"
              : "pending",
          amount: Number(payment?.amount ?? 999),
          currency: "INR",
          quotaGranted: s.quota,
          paymentReference: payment?.transactionReference || s.id,
          subscribedAt: s.createdAt.toISOString(),
          activatedAt: s.status === "ACTIVE" ? s.updatedAt.toISOString() : null,
          webhookEventId: payment?.webhookEvents[0]?.eventId ?? null,
        };
      }),
      paymentEvents: webhookEvents.map((e) => ({
        id: e.id,
        eventId: e.eventId,
        paymentReference: e.payment?.transactionReference || "-",
        providerId: e.payment?.providerId || "",
        providerName: e.payment?.provider.name || "Unknown",
        eventType: e.eventType,
        status: e.processingStatus.toLowerCase(),
        message: !e.signatureValid
          ? "Invalid signature"
          : e.processingStatus === "PROCESSED"
          ? e.eventType === "payment.failed"
            ? "Payment failed; quota unchanged"
            : "Payment confirmed; quota reset to 10"
          : e.processingStatus === "DUPLICATE"
          ? "Duplicate webhook ignored idempotently"
          : e.processingStatus === "REJECTED"
          ? "Webhook rejected"
          : e.processingStatus === "FAILED"
          ? "Webhook processing failed"
          : "Webhook received",
        createdAt: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
