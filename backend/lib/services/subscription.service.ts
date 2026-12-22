import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";

const SUBSCRIPTION_PERIOD_PRICE = 999;
const QUOTA_GRANTED = 10;

export async function createSubscriptionRequest(providerId: string) {
  const provider = await prisma.provider.findUnique({ where: { id: providerId } });
  if (!provider) {
    throw new AppError("Provider not found", 404, "NOT_FOUND");
  }

  const result = await prisma.$transaction(async (tx) => {
    // Serialize subscription requests per provider so double-clicks cannot
    // create two pending payments.
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(hashtext(${`prowider:subscription:${provider.id}`}))::text AS lock
    `;

    const existingPending = await tx.payment.findFirst({
      where: { providerId: provider.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      include: { subscription: true },
    });

    if (existingPending) {
      return { subscription: existingPending.subscription, payment: existingPending, reused: true };
    }

    const activeSubscription = await tx.subscription.findFirst({
      where: { providerId: provider.id, status: "ACTIVE" },
    });

    const currentProvider = await tx.provider.findUnique({
      where: { id: provider.id },
      select: { subscriptionStatus: true },
    });

    const hasActivePlan = Boolean(activeSubscription) || currentProvider?.subscriptionStatus === "ACTIVE";

    const transactionReference = `PAY-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    const subscription = await tx.subscription.create({
      data: {
        providerId: provider.id,
        status: "PENDING",
        quota: QUOTA_GRANTED,
      },
    });

    const payment = await tx.payment.create({
      data: {
        providerId: provider.id,
        subscriptionId: subscription.id,
        amount: SUBSCRIPTION_PERIOD_PRICE,
        status: "PENDING",
        transactionReference,
      },
    });

    // A renewal keeps the current ACTIVE status until the webhook confirms it.
    if (!hasActivePlan) {
      await tx.provider.update({
        where: { id: provider.id },
        data: { subscriptionStatus: "PENDING" },
      });
    }

    await tx.auditLog.create({
      data: {
        action: "PAYMENT_REQUEST",
        entityType: "Payment",
        entityId: payment.id,
        details: {
          providerId: provider.id,
          transactionReference,
          renewal: hasActivePlan,
        },
      },
    });

    return { subscription, payment, reused: false };
  });

  return {
    paymentId: result.payment.id,
    subscriptionId: result.subscription.id,
    transactionReference: result.payment.transactionReference,
    status: "PENDING",
    message: result.reused
      ? "An existing pending payment was reused. Awaiting webhook confirmation."
      : "Pending subscription and payment record created. Awaiting webhook confirmation.",
  };
}
