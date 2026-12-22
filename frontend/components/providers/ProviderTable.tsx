"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/common/StatusBadge";
import { QuotaProgress } from "@/components/common/QuotaProgress";
import type { Provider } from "@/types/provider";

interface ProviderTableProps {
  providers: Provider[];
}

export function ProviderTable({ providers }: ProviderTableProps) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[780px] text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
          <tr>
            <th className="px-4 py-3">Provider</th>
            <th className="px-4 py-3">Services Offered</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Monthly Quota</th>
            <th className="px-4 py-3">Received</th>
            <th className="px-4 py-3">Remaining</th>
            <th className="px-4 py-3 w-48">Utilization</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {providers.map((p) => (
            <tr key={p.id} className="transition-colors hover:bg-slate-50">
              <td className="px-4 py-3">
                <Link
                  href={`/providers/${p.id}`}
                  className="font-semibold text-blue-700 hover:underline"
                >
                  {p.name}
                </Link>
                <p className="text-xs text-slate-500">{p.providerCode}</p>
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1">
                  {p.servicesOffered.map((s) => (
                    <Badge key={s} variant="info">
                      {s}
                    </Badge>
                  ))}
                </div>
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={p.isActive ? "active" : "inactive"} />
              </td>
              <td className="px-4 py-3 font-medium text-slate-900">{p.monthlyQuota}</td>
              <td className="px-4 py-3 font-medium text-blue-700">{p.leadsReceived}</td>
              <td className="px-4 py-3 font-medium text-emerald-700">{p.remainingQuota}</td>
              <td className="px-4 py-3">
                <QuotaProgress received={p.leadsReceived} quota={p.monthlyQuota} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
