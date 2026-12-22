import type { ServiceType } from "./provider";

export type AllocationStatus = "allocated" | "pending_allocation" | "failed";

export interface LeadRecord {
  id: string;
  leadCode: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceType: ServiceType;
  description: string;
  allocationStatus: AllocationStatus;
  failureReason: string | null;
  pendingAllocationId?: string | null;
  allocationAttempts?: number;
  assignedProviders: {
    providerId: string;
    providerCode: string;
    providerName: string;
    assignedAt: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

export interface PendingAllocation {
  id: string;
  leadId: string;
  leadCode: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceType: ServiceType;
  allocationStatus: AllocationStatus;
  failureReason: string;
  attempts?: number;
  lastAttemptAt?: string | null;
  submittedAt: string;
}

export interface NotificationRecord {
  id: string;
  leadId: string;
  leadCode: string;
  providerId: string;
  providerName: string;
  providerEmail: string;
  status: "sent" | "failed" | "pending";
  failureReason: string | null;
  retryCount: number;
  lastAttemptAt: string;
  createdAt: string;
}
