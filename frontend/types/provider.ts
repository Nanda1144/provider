import type { SubscriptionRecord } from "./subscription";

export type ServiceType = "Service 1" | "Service 2" | "Service 3";

export interface Provider {
  id: string;
  providerCode: string;
  name: string;
  email: string;
  servicesOffered: ServiceType[];
  isActive: boolean;
  monthlyQuota: number;
  leadsReceived: number;
  remainingQuota: number;
  utilizationPercent: number;
  subscriptionStatus: "active" | "pending" | "inactive" | "expired" | "failed";
  lastAssignedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderQuotaHistoryPoint {
  month: number;
  year: number;
  allocatedCount: number;
  quotaLimit: number;
  utilizationPercent: number;
}

export interface ProviderReceivedLead {
  allocationId: string;
  leadId: string;
  leadCode: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceType: ServiceType;
  description: string;
  assignedAt: string;
}

export interface DashboardProvider extends Provider {
  leads: ProviderReceivedLead[];
}

export interface ProviderDetail extends Provider {
  leads: LeadAllocationItem[];
  subscriptions: SubscriptionRecord[];
  quotaHistory?: ProviderQuotaHistoryPoint[];
}

export interface LeadAllocationItem {
  allocationId: string;
  leadId: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceType: ServiceType;
  description: string;
  allocationStatus: "allocated" | "pending_allocation" | "failed";
  assignedAt: string;
  notificationStatus: "sent" | "failed" | "pending";
}
