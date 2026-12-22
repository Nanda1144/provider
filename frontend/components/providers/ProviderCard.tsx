"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/common/StatusBadge";
import { QuotaProgress } from "@/components/common/QuotaProgress";
import type { Provider } from "@/types/provider";

interface ProviderCardProps {
  provider: Provider;
}

export function ProviderCard({ provider }: ProviderCardProps) {
  return (
    <Link href={`/providers/${provider.id}`} className="group block">
      <Card className="h-full transition-all hover:border-blue-300 hover:shadow-md">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-medium text-slate-500">
                {provider.providerCode}
              </span>
              <CardTitle className="mt-0.5 flex items-center gap-1.5 text-base group-hover:text-blue-700">
                {provider.name}
                <ArrowUpRight className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" />
              </CardTitle>
            </div>
            <StatusBadge status={provider.isActive ? "active" : "inactive"} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {provider.servicesOffered.map((service) => (
              <Badge key={service} variant="info">
                {service}
              </Badge>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-md bg-slate-50 p-2.5 text-center">
            <div>
              <p className="text-[11px] text-slate-500">Quota</p>
              <p className="text-sm font-semibold text-slate-900">{provider.monthlyQuota}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Received</p>
              <p className="text-sm font-semibold text-blue-700">{provider.leadsReceived}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Remaining</p>
              <p className="text-sm font-semibold text-emerald-700">{provider.remainingQuota}</p>
            </div>
          </div>

          <QuotaProgress received={provider.leadsReceived} quota={provider.monthlyQuota} />
        </CardContent>
      </Card>
    </Link>
  );
}
