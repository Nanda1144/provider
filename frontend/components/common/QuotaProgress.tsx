"use client";

import { cn } from "@/lib/utils";

interface QuotaProgressProps {
  received: number;
  quota: number;
  showLabel?: boolean;
  className?: string;
}

export function QuotaProgress({
  received,
  quota,
  showLabel = true,
  className,
}: QuotaProgressProps) {
  const percent = quota > 0 ? Math.min(100, Math.round((received / quota) * 100)) : 0;

  const barColor =
    percent >= 90
      ? "bg-red-600"
      : percent >= 70
      ? "bg-amber-500"
      : "bg-blue-600";

  return (
    <div className={cn("w-full space-y-1", className)}>
      {showLabel && (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>
            {received} / {quota} leads
          </span>
          <span className="font-medium text-slate-900">{percent}%</span>
        </div>
      )}
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={cn("h-full rounded-full transition-all duration-300", barColor)}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
