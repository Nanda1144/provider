export type PaymentStatus = "pending" | "succeeded" | "failed";

export interface SubscriptionRecord {
  id: string;
  providerId: string;
  providerCode: string;
  providerName: string;
  subscriptionStatus: "active" | "pending" | "inactive" | "expired" | "failed";
  paymentStatus: PaymentStatus;
  amount: number;
  currency: string;
  quotaGranted: number;
  paymentReference: string;
  subscribedAt: string;
  activatedAt: string | null;
  webhookEventId: string | null;
}

export interface PaymentEventRecord {
  id: string;
  eventId: string;
  paymentReference: string;
  providerId: string;
  providerName: string;
  eventType: "payment.success" | "payment.failed";
  status: "processed" | "duplicate" | "rejected" | "received" | "failed";
  message: string;
  createdAt: string;
}
