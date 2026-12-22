"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { formatDate } from "@/lib/utils";
import type { NotificationRecord } from "@/types/lead";

interface NotificationsTableProps {
  items: NotificationRecord[];
  retryingId: string | null;
  onRetry?: (id: string) => void;
}

export function NotificationsTable({
  items,
  retryingId,
  onRetry,
}: NotificationsTableProps) {
  if (items.length === 0) {
    return (
      <EmptyState
        title="No notification records yet"
        description="Provider notification logs will appear here as leads are distributed."
      />
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
          <tr>
            <th className="px-4 py-3">Lead ID</th>
            <th className="px-4 py-3">Provider</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Failure Reason</th>
            <th className="px-4 py-3">Retries</th>
            <th className="px-4 py-3">Last Attempt</th>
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
                <p className="font-medium text-slate-900">{item.providerName}</p>
                <p className="text-xs text-slate-500">{item.providerEmail}</p>
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={item.status} />
              </td>
              <td className="px-4 py-3 text-xs text-red-700">
                {item.failureReason || <span className="text-slate-400">—</span>}
              </td>
              <td className="px-4 py-3 text-xs font-medium text-slate-700">
                {item.retryCount}
              </td>
              <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                {formatDate(item.lastAttemptAt)}
              </td>
              {onRetry && (
                <td className="px-4 py-3 text-right">
                  {item.status !== "sent" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={retryingId === item.id}
                      onClick={() => onRetry(item.id)}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${retryingId === item.id ? "animate-spin" : ""}`}
                      />
                      {retryingId === item.id ? "Retrying..." : "Retry Notification"}
                    </Button>
                  ) : (
                    <span className="text-xs text-emerald-700 font-medium">Delivered</span>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
