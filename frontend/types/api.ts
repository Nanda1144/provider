import type { DashboardProvider, ServiceType } from "./provider";
import type { LeadRecord, NotificationRecord, PendingAllocation } from "./lead";
import type { PaymentEventRecord, SubscriptionRecord } from "./subscription";

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
  details?: unknown;
}

export interface PaginatedLeadsResponse {
  leads: LeadRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface DashboardSummary {
  totalLeads: number;
  totalProviders: number;
  activeProviders: number;
  pendingAllocations: number;
  totalLeadsThisMonth: number;
  availableMonthlyCapacity: number;
}

export interface DashboardChartPoint {
  name: string;
  received: number;
  remaining: number;
  quota: number;
}

export interface ServiceBreakdownPoint {
  service: ServiceType;
  count: number;
}

export interface DashboardResponse {
  summary: DashboardSummary;
  providers: DashboardProvider[];
  chartData: DashboardChartPoint[];
  serviceBreakdown: ServiceBreakdownPoint[];
  pendingAllocations: PendingAllocation[];
  notifications: NotificationRecord[];
  subscriptions: SubscriptionRecord[];
  paymentEvents: PaymentEventRecord[];
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "provider";
}

export type RealtimeEventType =
  | "CONNECTED"
  | "LEAD_SUBMITTED"
  | "LEAD_DISTRIBUTED"
  | "PROVIDER_QUOTA_CHANGED"
  | "PROVIDER_UPDATED"
  | "ALLOCATION_PENDING"
  | "PAYMENT_SUCCEEDED"
  | "PAYMENT_FAILED"
  | "SUBSCRIPTION_ACTIVATED"
  | "NOTIFICATION_FAILED"
  | "NOTIFICATION_UPDATED";

export interface RealtimeLeadEvent {
  type: RealtimeEventType | string;
  eventId: string;
  timestamp: string;
  data?: {
    message?: string;
    leadId?: string;
    leadCode?: string;
    providerId?: string;
    providerIds?: string[];
    pendingAllocationId?: string;
    isActive?: boolean;
    [key: string]: unknown;
  };
  payload?: {
    lead?: LeadRecord;
    providerIds?: string[];
    message?: string;
  };
}
