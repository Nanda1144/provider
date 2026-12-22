import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyWebhookSignature } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { broadcastEvent } from "@/lib/services/event.service";
import { currentQuotaPeriod, runSerializedAllocation } from "@/lib/services/distribution.service";

const ALLOCATION_ADVISORY_LOCK = "prowider:allocation";
const QUOTA_GRANTED = 10;

interface WebhookPayload {
  eventId?: string;
  paymentReference?: string;
  transactionReference?: string;
  status?: string;
  eventType?: string;
  reason?: string;
}

export async function processPaymentWebhook(
  rawBody: string,
  signatureHeader: string | null
) {
  // Signature verification happens before trusting or validating the payload so
  // unsigned requests always receive the same 401 response.
  const signatureValid = verifyWebhookSignature(rawBody, signatureHeader);

  let payload: WebhookPayload = {};
  let parseError = false;

  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      parseError = true;
    } else {
      payload = parsed as WebhookPayload;
    }
  } catch {
    parseError = true;
  }

  if (!signatureValid) {
    const rejectedEventId = String(payload.eventId || "").trim();
    const rejectedTxRef = String(
      payload.paymentReference || payload.transactionReference || ""
    ).trim();

    await prisma.webhookEvent
      .create({
        data: {
          eventId: `rej-${rejectedEventId || "unparsed"}-${crypto.randomUUID()}`,
          eventType: "payment.unknown",
          signatureValid: false,
          processingStatus: "REJECTED",
          payload: (parseError
            ? { rawPreview: rawBody.slice(0, 500) }
            : payload) as Prisma.InputJsonValue,
        },
      })
      .catch(() => {});

    await prisma.auditLog.create({
      data: {
        action: "WEBHOOK_REJECTION",
        entityType: "WebhookEvent",
        entityId: rejectedEventId || "unparsed",
        details: { reason: "Invalid HMAC SHA-256 signature", txRef: rejectedTxRef },
      },
    });

    throw new AppError("Invalid webhook signature", 401, "INVALID_SIGNATURE");
  }

  if (parseError) {
    throw new AppError("Invalid JSON webhook payload", 400, "INVALID_JSON");
  }

  const eventId = String(payload.eventId || "").trim();
  const txRef = String(payload.paymentReference || payload.transactionReference || "").trim();
  const statusRaw = String(payload.status ?? payload.eventType ?? "").toLowerCase();
  const isFailure = statusRaw === "failed" || statusRaw.includes("fail");
  const isSuccess =
    statusRaw === "succeeded" || statusRaw === "success" || statusRaw.includes("success");

  if (!eventId || !txRef) {
    throw new AppError("eventId and paymentReference are required", 400, "MISSING_FIELDS");
  }

  if (!isFailure && !isSuccess) {
    throw new AppError(
      "Webhook status must be succeeded/success or failed",
      400,
      "INVALID_STATUS"
    );
  }

  const payment = await prisma.payment.findUnique({
    where: { transactionReference: txRef },
    include: { provider: true },
  });

  if (!payment) {
    throw new AppError(`Payment ${txRef} not found`, 404, "NOT_FOUND");
  }

  const now = new Date();
  const { month, year } = currentQuotaPeriod(now);

  const result = await runSerializedAllocation(() =>
    prisma.$transaction(
      async (tx) => {
        // Serialize with lead allocation so a quota reset cannot race a reservation.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${ALLOCATION_ADVISORY_LOCK}))::text AS lock`;

      // Idempotency at the database level. skipDuplicates makes concurrent
      // deliveries safe without aborting the transaction on a unique violation.
      const inserted = await tx.webhookEvent.createMany({
        data: [
          {
            eventId,
            paymentId: payment.id,
            eventType: isFailure ? "payment.failed" : "payment.success",
            signatureValid: true,
            processingStatus: "RECEIVED",
            payload: payload as Prisma.InputJsonValue,
          },
        ],
        skipDuplicates: true,
      });

      if (inserted.count === 0) {
        const existing = await tx.webhookEvent.findUnique({
          where: { eventId },
          include: { payment: { select: { status: true } } },
        });
        return {
          processed: false,
          duplicate: true,
          paymentStatus: existing?.payment?.status ?? payment.status,
          providerName: payment.provider.name,
          message: `Duplicate webhook event ${eventId} ignored idempotently.`,
        };
      }

      const lockedRows = await tx.$queryRaw<{ id: string; status: string }[]>`
        SELECT id, status FROM payments WHERE id = ${payment.id} FOR UPDATE
      `;
      const currentPaymentStatus = lockedRows[0]?.status ?? payment.status;

      if (isFailure) {
        if (currentPaymentStatus === "SUCCESS" || currentPaymentStatus === "FAILED") {
          await tx.webhookEvent.update({
            where: { eventId },
            data: { processingStatus: "DUPLICATE", processedAt: now },
          });
          return {
            processed: false,
            duplicate: true,
            paymentStatus: currentPaymentStatus,
            providerName: payment.provider.name,
            message:
              currentPaymentStatus === "SUCCESS"
                ? "Late failure webhook ignored; the payment is already successful."
                : "Duplicate failure webhook ignored idempotently.",
          };
        }

        await tx.payment.update({
          where: { id: payment.id },
          data: { status: "FAILED" },
        });

        await tx.subscription.update({
          where: { id: payment.subscriptionId },
          data: { status: "FAILED" },
        });

        const otherActive = await tx.subscription.findFirst({
          where: {
            providerId: payment.providerId,
            status: "ACTIVE",
            id: { not: payment.subscriptionId },
          },
        });

        const currentProvider = await tx.provider.findUnique({
          where: { id: payment.providerId },
          select: { subscriptionStatus: true },
        });

        await tx.provider.update({
          where: { id: payment.providerId },
          data:
            otherActive || currentProvider?.subscriptionStatus === "ACTIVE"
              ? { subscriptionStatus: "ACTIVE" }
              : { subscriptionStatus: "FAILED", isActive: false },
        });

        await tx.webhookEvent.update({
          where: { eventId },
          data: { processingStatus: "PROCESSED", processedAt: now },
        });

        await tx.auditLog.create({
          data: {
            action: "PAYMENT_FAILED",
            entityType: "Payment",
            entityId: payment.id,
            details: { eventId, reason: payload.reason || "Payment failed" },
          },
        });

        return {
          processed: true,
          duplicate: false,
          paymentStatus: "FAILED",
          providerName: payment.provider.name,
          message:
            "Failed payment recorded. Quota is unchanged and no leads are allocated against the failed subscription.",
        };
      }

      if (currentPaymentStatus === "SUCCESS") {
        await tx.webhookEvent.update({
          where: { eventId },
          data: { processingStatus: "DUPLICATE", processedAt: now },
        });
        return {
          processed: false,
          duplicate: true,
          paymentStatus: "SUCCESS",
          providerName: payment.provider.name,
          message: "Duplicate success webhook ignored idempotently.",
        };
      }

      if (currentPaymentStatus === "FAILED") {
        await tx.webhookEvent.update({
          where: { eventId },
          data: { processingStatus: "DUPLICATE", processedAt: now },
        });
        return {
          processed: false,
          duplicate: true,
          paymentStatus: "FAILED",
          providerName: payment.provider.name,
          message:
            "Success webhook ignored; the payment is already marked failed. Create a new subscription request.",
        };
      }

      const endDate = new Date(now);
      endDate.setUTCMonth(endDate.getUTCMonth() + 1);

      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "SUCCESS" },
      });

      // A successful renewal replaces any previous active subscription.
      await tx.subscription.updateMany({
        where: {
          providerId: payment.providerId,
          status: "ACTIVE",
          id: { not: payment.subscriptionId },
        },
        data: { status: "EXPIRED" },
      });

      await tx.subscription.update({
        where: { id: payment.subscriptionId },
        data: {
          status: "ACTIVE",
          startDate: now,
          endDate,
          quota: QUOTA_GRANTED,
        },
      });

      await tx.provider.update({
        where: { id: payment.providerId },
        data: {
          subscriptionStatus: "ACTIVE",
          isActive: true,
          monthlyQuota: QUOTA_GRANTED,
        },
      });

      // Reset the current UTC month ledger: quotaLimit = 10, allocatedCount = 0.
      await tx.providerQuota.upsert({
        where: {
          providerId_month_year: {
            providerId: payment.providerId,
            month,
            year,
          },
        },
        update: {
          allocatedCount: 0,
          quotaLimit: QUOTA_GRANTED,
        },
        create: {
          providerId: payment.providerId,
          month,
          year,
          allocatedCount: 0,
          quotaLimit: QUOTA_GRANTED,
        },
      });

      await tx.webhookEvent.update({
        where: { eventId },
        data: { processingStatus: "PROCESSED", processedAt: now },
      });

      await tx.auditLog.create({
        data: {
          action: "PAYMENT_CONFIRMATION",
          entityType: "Payment",
          entityId: payment.id,
          details: {
            eventId,
            providerId: payment.providerId,
            quotaResetTo: QUOTA_GRANTED,
            subscriptionId: payment.subscriptionId,
          },
        },
      });

      return {
        processed: true,
        duplicate: false,
        paymentStatus: "SUCCESS",
        providerName: payment.provider.name,
        message: "Subscription activated and monthly quota reset to 10.",
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 30000,
      timeout: 60000,
    }
    )
  );

  if (result.processed && result.paymentStatus === "SUCCESS") {
    broadcastEvent({
      type: "PAYMENT_SUCCEEDED",
      data: {
        paymentId: payment.id,
        providerId: payment.providerId,
        message: `Payment confirmed for ${result.providerName}. Quota reset to 10.`,
      },
    });
    broadcastEvent({
      type: "SUBSCRIPTION_ACTIVATED",
      data: {
        providerIds: [payment.providerId],
        message: `Subscription activated for ${result.providerName}. Monthly quota reset to 10.`,
      },
    });
  } else if (result.processed && result.paymentStatus === "FAILED") {
    broadcastEvent({
      type: "PAYMENT_FAILED",
      data: {
        paymentId: payment.id,
        providerId: payment.providerId,
        message: `Payment failed for ${result.providerName}. Quota unchanged.`,
      },
    });
  }

  return {
    ...result,
    monthlyQuota:
      result.processed && result.paymentStatus === "SUCCESS" ? QUOTA_GRANTED : undefined,
    leadsReceived: result.processed && result.paymentStatus === "SUCCESS" ? 0 : undefined,
  };
}
