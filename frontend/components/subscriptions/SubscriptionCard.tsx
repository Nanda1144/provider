"use client";

import { CreditCard, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatDate } from "@/lib/utils";
import type { Provider } from "@/types/provider";
import type { SubscriptionRecord } from "@/types/subscription";

interface SubscriptionCardProps {
  provider: Provider;
  latestSubscription?: SubscriptionRecord;
  subscribing: boolean;
  onSubscribe?: (providerId: string) => void;
}

export function SubscriptionCard({
  provider,
  latestSubscription,
  subscribing,
  onSubscribe,
}: SubscriptionCardProps) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle>{provider.name}</CardTitle>
            <CardDescription>{provider.providerCode}</CardDescription>
          </div>
          <StatusBadge status={provider.subscriptionStatus} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-md bg-slate-50 p-3 text-xs">
          <div>
            <p className="text-slate-500">Current Quota</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">
              {provider.remainingQuota} / {provider.monthlyQuota}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Payment Status</p>
            <div className="mt-0.5">
              {latestSubscription ? (
                <StatusBadge status={latestSubscription.paymentStatus} />
              ) : (
                <span className="text-xs text-slate-500">No payments yet</span>
              )}
            </div>
          </div>
          <div className="col-span-2">
            <p className="text-slate-500">Last Subscription Date</p>
            <p className="mt-0.5 font-medium text-slate-800">
              {latestSubscription ? formatDate(latestSubscription.subscribedAt) : "Initial Plan"}
            </p>
          </div>
        </div>

        {onSubscribe ? (
          <>
            <Button
              className="w-full"
              disabled={subscribing}
              onClick={() => onSubscribe(provider.id)}
            >
              {subscribing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating Pending Request...
                </>
              ) : (
                <>
                  <CreditCard className="h-4 w-4" />
                  Subscribe (₹999 / 10 Leads)
                </>
              )}
            </Button>
            <p className="text-[11px] text-slate-500">
              Creates a pending payment record. Quota resets to 10 only after verified webhook
              confirmation.
            </p>
          </>
        ) : (
          <p className="text-xs text-slate-500">
            View only. An administrator can initiate subscription payments and webhook tests.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
