import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { broadcastEvent } from "@/lib/services/event.service";

export interface NotificationAdapterResult {
  delivered: boolean;
  reason?: string;
}

async function deliverViaAdapter(params: {
  providerEmail: string;
  providerName: string;
  leadCode: string;
  simulateFailure?: boolean;
}): Promise<NotificationAdapterResult> {
  if (params.simulateFailure) {
    return {
      delivered: false,
      reason: "Simulated email gateway timeout",
    };
  }

  // Adapter hook: integrate SendGrid/SES/Nodemailer when SMTP_HOST is configured.
  if (!process.env.SMTP_HOST && process.env.REQUIRE_SMTP === "true") {
    return {
      delivered: false,
      reason: "Email provider not configured (SMTP_HOST missing)",
    };
  }

  return { delivered: true };
}

export async function dispatchNotification(
  notificationId: string,
  options?: { simulateFailure?: boolean }
) {
  const notification = await prisma.notification.findUnique({
    where: { id: notificationId },
    include: {
      provider: true,
      leadAssignment: { include: { lead: true } },
    },
  });

  if (!notification) {
    throw new AppError("Notification not found", 404, "NOT_FOUND");
  }

  if (notification.status === "SENT") {
    return notification;
  }

  const result = await deliverViaAdapter({
    providerEmail: notification.provider.email,
    providerName: notification.provider.name,
    leadCode: notification.leadAssignment.lead.leadCode,
    simulateFailure: options?.simulateFailure,
  });

  const updated = await prisma.notification.update({
    where: { id: notification.id },
    data: {
      status: result.delivered ? "SENT" : "FAILED",
      failureReason: result.delivered ? null : result.reason || "Delivery failed",
      retryCount: { increment: 1 },
      lastAttemptAt: new Date(),
    },
  });

  await prisma.auditLog.create({
    data: {
      action: result.delivered ? "NOTIFICATION_SENT" : "NOTIFICATION_FAILURE",
      entityType: "Notification",
      entityId: updated.id,
      details: {
        providerId: notification.providerId,
        leadId: notification.leadAssignment.leadId,
        reason: updated.failureReason,
      },
    },
  });

  broadcastEvent({
    type: result.delivered ? "NOTIFICATION_UPDATED" : "NOTIFICATION_FAILED",
    data: {
      notificationId: updated.id,
      providerId: notification.providerId,
      leadId: notification.leadAssignment.leadId,
      status: updated.status,
      message: result.delivered
        ? `Notification delivered to ${notification.provider.name}`
        : `Notification failed for ${notification.provider.name}: ${updated.failureReason}`,
    },
  });

  return updated;
}

export async function listNotifications() {
  const items = await prisma.notification.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      provider: true,
      leadAssignment: { include: { lead: true } },
    },
  });

  return items.map((n) => ({
    id: n.id,
    leadId: n.leadAssignment.leadId,
    leadCode: n.leadAssignment.lead.leadCode,
    providerId: n.providerId,
    providerName: n.provider.name,
    providerEmail: n.provider.email,
    status: n.status.toLowerCase(),
    failureReason: n.failureReason,
    retryCount: n.retryCount,
    lastAttemptAt: (n.lastAttemptAt || n.createdAt).toISOString(),
    createdAt: n.createdAt.toISOString(),
  }));
}
