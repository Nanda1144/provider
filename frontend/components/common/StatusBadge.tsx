"use client";

import { Badge } from "@/components/ui/badge";

interface StatusBadgeProps {
  status: string;
  label?: string;
}

export function StatusBadge({ status, label }: StatusBadgeProps) {
  const normalized = status.toLowerCase();

  let variant: "success" | "warning" | "destructive" | "info" | "secondary" = "secondary";
  if (
    ["active", "allocated", "sent", "succeeded", "processed", "connected"].includes(normalized)
  ) {
    variant = "success";
  } else if (["pending", "pending_allocation", "reconnecting", "received"].includes(normalized)) {
    variant = "warning";
  } else if (
    ["inactive", "failed", "expired", "rejected", "rejected_signature"].includes(normalized)
  ) {
    variant = "destructive";
  } else if (["duplicate", "ignored_duplicate"].includes(normalized)) {
    variant = "info";
  }

  const display =
    label ||
    status
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());

  return <Badge variant={variant}>{display}</Badge>;
}
