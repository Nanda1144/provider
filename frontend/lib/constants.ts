import type { ServiceType } from "@/types/provider";

export const SERVICE_OPTIONS: { value: ServiceType; label: string; description: string }[] = [
  {
    value: "Service 1",
    label: "Service 1",
    description: "Home & Office Shifting / Core Packing",
  },
  {
    value: "Service 2",
    label: "Service 2",
    description: "Vehicle & Specialized Logistics",
  },
  {
    value: "Service 3",
    label: "Service 3",
    description: "Full-Service Relocation & Storage",
  },
];

export const DEFAULT_MONTHLY_QUOTA = 10;

export const API_TIMEOUT_MS = 15000;

export const BULK_REQUEST_TIMEOUT_MS = 240000;
