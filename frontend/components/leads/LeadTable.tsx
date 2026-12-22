"use client";

import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatDate } from "@/lib/utils";
import type { LeadRecord } from "@/types/lead";

interface LeadTableProps {
  leads: LeadRecord[];
}

export function LeadTable({ leads }: LeadTableProps) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[960px] text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
          <tr>
            <th className="px-4 py-3">Customer</th>
            <th className="px-4 py-3">Mobile</th>
            <th className="px-4 py-3">City</th>
            <th className="px-4 py-3">Service</th>
            <th className="px-4 py-3 max-w-xs">Requirement</th>
            <th className="px-4 py-3">Assigned Providers</th>
            <th className="px-4 py-3">Assigned Date</th>
            <th className="px-4 py-3">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {leads.map((lead) => (
            <tr key={lead.id} className="transition-colors hover:bg-slate-50">
              <td className="px-4 py-3">
                <p className="font-medium text-slate-900">{lead.customerName}</p>
                <p className="text-xs text-slate-500">{lead.leadCode}</p>
              </td>
              <td className="px-4 py-3 font-mono text-xs text-slate-700">
                {lead.mobileNumber}
              </td>
              <td className="px-4 py-3 text-slate-700">{lead.city}</td>
              <td className="px-4 py-3">
                <Badge variant="info">{lead.serviceType}</Badge>
              </td>
              <td className="px-4 py-3 max-w-xs">
                <p className="line-clamp-2 text-xs text-slate-600" title={lead.description}>
                  {lead.description}
                </p>
              </td>
              <td className="px-4 py-3">
                {lead.assignedProviders.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {lead.assignedProviders.map((ap) => (
                      <Badge key={ap.providerId} variant="secondary">
                        {ap.providerName}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">Unassigned</span>
                )}
              </td>
              <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                {formatDate(lead.createdAt)}
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={lead.allocationStatus} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
