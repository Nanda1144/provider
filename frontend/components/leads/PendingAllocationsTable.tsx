"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { formatDate } from "@/lib/utils";
import type { PendingAllocation } from "@/types/lead";

interface PendingAllocationsTableProps {
  items: PendingAllocation[];
  retryingId: string | null;
  onRetry?: (id: string) => void;
}

export function PendingAllocationsTable({
  items,
  retryingId,
  onRetry,
}: PendingAllocationsTableProps) {
  if (items.length === 0) {
    return (
      <EmptyState
        title="No pending allocations"
        description="All submitted leads have been distributed to three eligible providers."
      />
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
          <tr>
            <th className="px-4 py-3">Lead ID</th>
            <th className="px-4 py-3">Customer</th>
            <th className="px-4 py-3">Service</th>
            <th className="px-4 py-3">Submitted</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Failure Reason</th>
            {onRetry && <th className="px-4 py-3 text-right">Action</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {items.map((item) => (
            <tr key={item.id} className="hover:bg-slate-50">
              <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                {item.leadCode}
              </td>
              <td className="px-4 py-3">
                <p className="font-medium text-slate-900">{item.customerName}</p>
                <p className="text-xs text-slate-500">{item.mobileNumber}</p>
              </td>
              <td className="px-4 py-3">
                <Badge variant="info">{item.serviceType}</Badge>
              </td>
              <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                {formatDate(item.submittedAt)}
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={item.allocationStatus} />
              </td>
              <td className="px-4 py-3 text-xs text-red-700 max-w-xs">
                <p>{item.failureReason}</p>
                {typeof item.attempts === "number" && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Attempts: {item.attempts}
                    {item.lastAttemptAt ? ` · last ${formatDate(item.lastAttemptAt)}` : ""}
                  </p>
                )}
              </td>
              {onRetry && (
                <td className="px-4 py-3 text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={retryingId === item.id}
                    onClick={() => onRetry(item.id)}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${retryingId === item.id ? "animate-spin" : ""}`}
                    />
                    {retryingId === item.id ? "Retrying..." : "Retry"}
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
