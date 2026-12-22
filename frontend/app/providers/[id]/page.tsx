"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Mail, RefreshCw } from "lucide-react";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useRealtime } from "@/hooks/use-realtime";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatCard } from "@/components/dashboard/StatCard";
import { QuotaProgress } from "@/components/common/QuotaProgress";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingSkeleton } from "@/components/common/LoadingSkeleton";
import { ErrorState } from "@/components/common/ErrorState";
import { EmptyState } from "@/components/common/EmptyState";
import { SubscriptionCard } from "@/components/subscriptions/SubscriptionCard";
import { NotificationToast, type ToastItem } from "@/components/common/NotificationToast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ProviderDetail } from "@/types/provider";
import type { RealtimeLeadEvent } from "@/types/api";
import { FileSpreadsheet, Gauge, Layers, CheckCircle2 } from "lucide-react";

export default function ProviderDetailPage() {
  const params = useParams<{ id: string }>();
  const providerId = params?.id;
  const { user, loading: authLoading, logout } = useAuth({ requireAuth: true });
  const isAdmin = user?.role === "admin";
  const isReady = !authLoading && Boolean(user) && Boolean(providerId);

  const [provider, setProvider] = useState<ProviderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subscribing, setSubscribing] = useState(false);
  const [togglingActive, setTogglingActive] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const fetchDetail = useCallback(
    async (silent = false) => {
      if (!providerId) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await apiClient.get<ProviderDetail>(`/api/providers/${providerId}`);
        setProvider(res);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load provider details");
      } finally {
        setLoading(false);
      }
    },
    [providerId]
  );

  useEffect(() => {
    if (isReady) {
      fetchDetail();
    }
  }, [isReady, fetchDetail]);

  const handleRealtime = useCallback(
    (event: RealtimeLeadEvent) => {
      const eventType = String(event.type || "").toLowerCase();
      if (eventType === "connected") {
        fetchDetail(true);
        return;
      }

      const data = event.data;
      const providerIds = data?.providerIds;
      const singleProviderId = data?.providerId;
      const affectsThisProvider =
        (providerIds && providerIds.includes(String(providerId))) ||
        (singleProviderId && singleProviderId === String(providerId));

      if (affectsThisProvider || (!providerIds && !singleProviderId)) {
        fetchDetail(true);
        if (data?.message) {
          pushToast({
            title: "Provider Updated",
            description: data.message,
            variant: eventType === "payment_failed" || eventType === "notification_failed"
              ? "error"
              : "success",
          });
        }
      }
    },
    [fetchDetail, providerId, pushToast]
  );

  const { connectionStatus } = useRealtime(isReady, handleRealtime);

  const handleToggleActive = async () => {
    if (!provider) return;
    setTogglingActive(true);
    try {
      const next = !provider.isActive;
      const res = await apiClient.patch<{ message: string }>(`/api/providers/${provider.id}`, {
        isActive: next,
      });
      pushToast({
        title: next ? "Provider Activated" : "Provider Deactivated",
        description: res.message,
        variant: next ? "success" : "info",
      });
      fetchDetail(true);
    } catch (err) {
      pushToast({
        title: "Update Failed",
        description: err instanceof ApiError ? err.message : "Could not update provider status",
        variant: "error",
      });
    } finally {
      setTogglingActive(false);
    }
  };

  const handleSubscribe = async (id: string) => {
    setSubscribing(true);
    try {
      const res = await apiClient.post<{ message: string }>("/api/subscribe", {
        providerId: id,
      });
      pushToast({
        title: "Pending Subscription Created",
        description: res.message,
        variant: "info",
      });
      fetchDetail(true);
    } catch (err) {
      pushToast({
        title: "Subscription Failed",
        description: err instanceof ApiError ? err.message : "Could not initiate subscription",
        variant: "error",
      });
    } finally {
      setSubscribing(false);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  return (
    <DashboardLayout
      title={provider ? `${provider.name} (${provider.providerCode})` : "Provider Details"}
      subtitle="Monthly quota utilization, received lead history, and subscription status"
      user={user}
      connectionStatus={connectionStatus}
      onLogout={logout}
      actions={
        <div className="flex items-center gap-2">
          <Link href="/dashboard">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Dashboard
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => fetchDetail()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      }
    >
      {error ? (
        <ErrorState message={error} onRetry={() => fetchDetail()} />
      ) : loading || !provider ? (
        <LoadingSkeleton rows={8} />
      ) : (
        <div className="space-y-6">
          {/* Provider Summary */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Monthly Quota"
              value={provider.monthlyQuota}
              icon={Layers}
              accent="slate"
            />
            <StatCard
              title="Leads Received"
              value={provider.leadsReceived}
              icon={FileSpreadsheet}
              accent="blue"
            />
            <StatCard
              title="Remaining Quota"
              value={provider.remainingQuota}
              icon={Gauge}
              accent="emerald"
            />
            <StatCard
              title="Utilization"
              value={`${provider.utilizationPercent}%`}
              icon={CheckCircle2}
              accent="blue"
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle>{provider.name}</CardTitle>
                    <CardDescription className="mt-1 flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5" />
                      {provider.email}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={provider.isActive ? "active" : "inactive"} />
                    {isAdmin && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={togglingActive}
                        onClick={handleToggleActive}
                      >
                        {togglingActive
                          ? "Updating..."
                          : provider.isActive
                          ? "Deactivate"
                          : "Activate"}
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
                    Services Offered
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {provider.servicesOffered.map((service) => (
                      <Badge key={service} variant="info">
                        {service}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
                    Monthly Utilization Progress
                  </p>
                  <QuotaProgress
                    received={provider.leadsReceived}
                    quota={provider.monthlyQuota}
                  />
                </div>

                {provider.quotaHistory && provider.quotaHistory.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
                      Recent Quota History
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {provider.quotaHistory.map((q) => (
                        <div
                          key={`${q.year}-${q.month}`}
                          className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                        >
                          <span className="font-medium text-slate-800">
                            {String(q.month).padStart(2, "0")}/{q.year}
                          </span>
                          <span className="ml-2 text-slate-600">
                            {q.allocatedCount}/{q.quotaLimit}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <SubscriptionCard
              provider={provider}
              latestSubscription={provider.subscriptions[0]}
              subscribing={subscribing}
              onSubscribe={handleSubscribe}
            />
          </div>

          {/* Lead History */}
          <Card>
            <CardHeader>
              <CardTitle>Received Lead History ({provider.leads.length})</CardTitle>
              <CardDescription>
                All customer enquiries automatically routed to {provider.name}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {provider.leads.length === 0 ? (
                <EmptyState
                  title="No leads assigned yet"
                  description={`${provider.name} has not received any leads in the current cycle.`}
                />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[780px] text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Mobile</th>
                        <th className="px-4 py-3">City</th>
                        <th className="px-4 py-3">Service</th>
                        <th className="px-4 py-3 max-w-xs">Description</th>
                        <th className="px-4 py-3">Assigned Date</th>
                        <th className="px-4 py-3">Notification</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {provider.leads.map((lead) => (
                        <tr key={lead.allocationId} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {lead.customerName}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700">
                            {lead.mobileNumber}
                          </td>
                          <td className="px-4 py-3 text-slate-700">{lead.city}</td>
                          <td className="px-4 py-3">
                            <Badge variant="info">{lead.serviceType}</Badge>
                          </td>
                          <td className="px-4 py-3 max-w-xs text-xs text-slate-600">
                            {lead.description}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {formatDate(lead.assignedAt)}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={lead.notificationStatus} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <NotificationToast
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </DashboardLayout>
  );
}
