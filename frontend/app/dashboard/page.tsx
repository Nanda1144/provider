"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  UserCheck,
  FileSpreadsheet,
  Clock,
  CalendarDays,
  Gauge,
  LayoutGrid,
  Table as TableIcon,
  RefreshCw,
} from "lucide-react";
import { apiClient, ApiError } from "@/lib/api-client";
import { SERVICE_OPTIONS } from "@/lib/constants";
import { formatDate } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useDashboard } from "@/hooks/use-dashboard";
import { useLeads } from "@/hooks/use-leads";
import { useRealtime } from "@/hooks/use-realtime";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatCard } from "@/components/dashboard/StatCard";
import { AnalyticsCharts } from "@/components/dashboard/AnalyticsCharts";
import { ProviderCard } from "@/components/providers/ProviderCard";
import { ProviderTable } from "@/components/providers/ProviderTable";
import { ProviderSections } from "@/components/providers/ProviderSections";
import { LeadTable } from "@/components/leads/LeadTable";
import { PendingAllocationsTable } from "@/components/leads/PendingAllocationsTable";
import { NotificationsTable } from "@/components/leads/NotificationsTable";
import { SubscriptionCard } from "@/components/subscriptions/SubscriptionCard";
import { SearchBar } from "@/components/common/SearchBar";
import { FilterDropdown } from "@/components/common/FilterDropdown";
import { Pagination } from "@/components/common/Pagination";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CardGridSkeleton, LoadingSkeleton } from "@/components/common/LoadingSkeleton";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { NotificationToast, type ToastItem } from "@/components/common/NotificationToast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RealtimeLeadEvent } from "@/types/api";

type OpsTab = "leads" | "pending" | "notifications" | "subscriptions";

export default function DashboardPage() {
  const { user, loading: authLoading, logout } = useAuth({ requireAuth: true });
  const isReady = !authLoading && Boolean(user);
  const isAdmin = user?.role === "admin";

  const {
    data: dashboard,
    loading: dashLoading,
    error: dashError,
    refresh: refreshDashboard,
  } = useDashboard(isReady);

  const {
    data: leadsData,
    loading: leadsLoading,
    error: leadsError,
    filters,
    updateFilters,
    resetFilters,
    refresh: refreshLeads,
  } = useLeads(isReady);

  const [providerView, setProviderView] = useState<"grid" | "table">("grid");
  const [activeTab, setActiveTab] = useState<OpsTab>("leads");
  const [searchInput, setSearchInput] = useState("");
  const [retryingAllocId, setRetryingAllocId] = useState<string | null>(null);
  const [retryingNotifId, setRetryingNotifId] = useState<string | null>(null);
  const [subscribingProviderId, setSubscribingProviderId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Debounce search input to backend query
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== filters.search) {
        updateFilters({ search: searchInput });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, filters.search, updateFilters]);

  const handleRealtimeEvent = useCallback(
    (event: RealtimeLeadEvent) => {
      const eventType = String(event.type || "").toLowerCase();

      // Always refresh, including on (re)connect, so events missed while the
      // stream was disconnected cannot leave stale UI behind.
      refreshDashboard(true);
      refreshLeads(true);

      if (eventType === "connected") return;

      const description = event.data?.message || event.payload?.message;

      const toastConfig: Record<
        string,
        { title: string; variant: ToastItem["variant"] }
      > = {
        lead_distributed: { title: "New Lead Distributed", variant: "success" },
        allocation_pending: { title: "Lead Pending Allocation", variant: "info" },
        lead_pending: { title: "Lead Pending Allocation", variant: "info" },
        payment_succeeded: { title: "Payment Confirmed", variant: "success" },
        payment_failed: { title: "Payment Failed", variant: "error" },
        subscription_activated: { title: "Subscription Activated", variant: "success" },
        notification_updated: { title: "Notification Delivered", variant: "success" },
        notification_failed: { title: "Notification Failed", variant: "error" },
        provider_updated: { title: "Provider Updated", variant: "success" },
      };

      const toast = toastConfig[eventType];
      if (!toast) return;

      pushToast({
        title: toast.title,
        description,
        variant: toast.variant,
      });
    },
    [pushToast, refreshDashboard, refreshLeads]
  );

  const { connectionStatus } = useRealtime(isReady, handleRealtimeEvent);

  const handleRetryAllocation = async (id: string) => {
    setRetryingAllocId(id);
    try {
      const res = await apiClient.post<{ message: string }>(`/api/allocations/${id}/retry`);
      pushToast({ title: "Allocation Retried", description: res.message, variant: "success" });
      refreshDashboard(true);
      refreshLeads(true);
    } catch (err) {
      pushToast({
        title: "Retry Failed",
        description: err instanceof ApiError ? err.message : "Could not allocate lead",
        variant: "error",
      });
    } finally {
      setRetryingAllocId(null);
    }
  };

  const handleRetryNotification = async (id: string) => {
    setRetryingNotifId(id);
    try {
      const res = await apiClient.post<{ message: string }>(`/api/notifications/${id}/retry`);
      pushToast({ title: "Notification Delivered", description: res.message, variant: "success" });
      refreshDashboard(true);
    } catch (err) {
      pushToast({
        title: "Retry Failed",
        description: err instanceof ApiError ? err.message : "Notification retry failed",
        variant: "error",
      });
    } finally {
      setRetryingNotifId(null);
    }
  };

  const handleSubscribe = async (providerId: string) => {
    setSubscribingProviderId(providerId);
    try {
      const res = await apiClient.post<{ message: string }>("/api/subscribe", { providerId });
      pushToast({
        title: "Pending Payment Created",
        description: res.message,
        variant: "info",
      });
      refreshDashboard(true);
    } catch (err) {
      pushToast({
        title: "Subscription Request Failed",
        description: err instanceof ApiError ? err.message : "Could not initiate subscription",
        variant: "error",
      });
    } finally {
      setSubscribingProviderId(null);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="mx-auto max-w-7xl p-6">
        <CardGridSkeleton count={4} />
      </div>
    );
  }

  return (
    <DashboardLayout
      title="Provider Operations Dashboard"
      subtitle="Live monitoring across all 8 providers, lead allocations, quotas, and subscriptions"
      user={user}
      connectionStatus={connectionStatus}
      onLogout={logout}
      actions={
        <div className="flex items-center gap-2">
          <Link href="/request-service">
            <Button variant="outline" size="sm">
              New Enquiry
            </Button>
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              refreshDashboard();
              refreshLeads();
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      }
    >
      <div className="space-y-8">
        {dashError ? (
          <ErrorState message={dashError} onRetry={() => refreshDashboard()} />
        ) : dashLoading || !dashboard ? (
          <CardGridSkeleton count={6} />
        ) : (
          <>
            {/* 6 Overview Stat Cards */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard
                title="Total Leads"
                value={dashboard.summary.totalLeads}
                icon={FileSpreadsheet}
                accent="blue"
              />
              <StatCard
                title="Total Providers"
                value={dashboard.summary.totalProviders}
                icon={Users}
                accent="slate"
              />
              <StatCard
                title="Active Providers"
                value={dashboard.summary.activeProviders}
                icon={UserCheck}
                accent="emerald"
              />
              <StatCard
                title="Pending Allocations"
                value={dashboard.summary.pendingAllocations}
                icon={Clock}
                accent="amber"
              />
              <StatCard
                title="Leads This Month"
                value={dashboard.summary.totalLeadsThisMonth}
                icon={CalendarDays}
                accent="blue"
              />
              <StatCard
                title="Available Capacity"
                value={dashboard.summary.availableMonthlyCapacity}
                subtitle="Remaining monthly slots"
                icon={Gauge}
                accent="emerald"
              />
            </section>

            {/* Analytics Charts */}
            <AnalyticsCharts
              chartData={dashboard.chartData}
              serviceBreakdown={dashboard.serviceBreakdown}
            />

            {/* Provider Allocation Overview */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Provider Allocation Overview (8 Providers)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Click any provider to view detailed lead history and subscription controls.
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-1">
                  <Button
                    size="sm"
                    variant={providerView === "grid" ? "default" : "ghost"}
                    onClick={() => setProviderView("grid")}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Grid
                  </Button>
                  <Button
                    size="sm"
                    variant={providerView === "table" ? "default" : "ghost"}
                    onClick={() => setProviderView("table")}
                  >
                    <TableIcon className="h-3.5 w-3.5" />
                    Table
                  </Button>
                </div>
              </div>

              {providerView === "grid" ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {dashboard.providers.map((provider) => (
                    <ProviderCard key={provider.id} provider={provider} />
                  ))}
                </div>
              ) : (
                <ProviderTable providers={dashboard.providers} />
              )}
            </section>

            <ProviderSections providers={dashboard.providers} />

            {/* Operations Tabs */}
            <section className="space-y-4">
              <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
                <Button
                  size="sm"
                  variant={activeTab === "leads" ? "default" : "outline"}
                  onClick={() => setActiveTab("leads")}
                >
                  Lead Management ({leadsData?.pagination.total ?? 0})
                </Button>
                <Button
                  size="sm"
                  variant={activeTab === "pending" ? "default" : "outline"}
                  onClick={() => setActiveTab("pending")}
                >
                  Pending Allocations ({dashboard.pendingAllocations.length})
                </Button>
                <Button
                  size="sm"
                  variant={activeTab === "notifications" ? "default" : "outline"}
                  onClick={() => setActiveTab("notifications")}
                >
                  Notifications ({dashboard.notifications.length})
                </Button>
                <Button
                  size="sm"
                  variant={activeTab === "subscriptions" ? "default" : "outline"}
                  onClick={() => setActiveTab("subscriptions")}
                >
                  Subscriptions & Webhooks
                </Button>
              </div>

              {activeTab === "leads" && (
                <Card>
                  <CardHeader>
                    <CardTitle>Lead Management</CardTitle>
                    <CardDescription>
                      Server-side search, filtering, and pagination across all customer enquiries
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
                      <div className="md:col-span-2">
                        <SearchBar value={searchInput} onChange={setSearchInput} />
                      </div>
                      <FilterDropdown
                        value={filters.service}
                        onChange={(service) => updateFilters({ service })}
                        options={[
                          { value: "all", label: "All Services" },
                          ...SERVICE_OPTIONS.map((s) => ({
                            value: s.value,
                            label: s.label,
                          })),
                        ]}
                      />
                      <FilterDropdown
                        value={filters.providerId}
                        onChange={(providerId) => updateFilters({ providerId })}
                        options={[
                          { value: "all", label: "All Providers" },
                          ...dashboard.providers.map((p) => ({
                            value: p.id,
                            label: p.name,
                          })),
                        ]}
                      />
                      <div className="flex gap-2">
                        <input
                          type="date"
                          value={filters.date}
                          onChange={(e) => updateFilters({ date: e.target.value })}
                          aria-label="Filter by date"
                          className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        {(filters.search ||
                          filters.service !== "all" ||
                          filters.providerId !== "all" ||
                          filters.date) && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-10 shrink-0"
                            onClick={() => {
                              setSearchInput("");
                              resetFilters();
                            }}
                          >
                            Reset
                          </Button>
                        )}
                      </div>
                    </div>

                    {leadsError ? (
                      <ErrorState message={leadsError} onRetry={() => refreshLeads()} />
                    ) : leadsLoading ? (
                      <LoadingSkeleton rows={5} />
                    ) : !leadsData || leadsData.leads.length === 0 ? (
                      <EmptyState
                        title="No matching leads found"
                        description="Try adjusting your search or filter criteria, or submit a new enquiry."
                        actionLabel="Clear Filters"
                        onAction={() => {
                          setSearchInput("");
                          resetFilters();
                        }}
                      />
                    ) : (
                      <>
                        <LeadTable leads={leadsData.leads} />
                        <Pagination
                          page={leadsData.pagination.page}
                          totalPages={leadsData.pagination.totalPages}
                          total={leadsData.pagination.total}
                          onPageChange={(page) => updateFilters({ page })}
                        />
                      </>
                    )}
                  </CardContent>
                </Card>
              )}

              {activeTab === "pending" && (
                <Card>
                  <CardHeader>
                    <CardTitle>Pending Allocation Management</CardTitle>
                    <CardDescription>
                      Leads that could not be distributed to three providers due to quota exhaustion
                      or inactive mandatory providers.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <PendingAllocationsTable
                      items={dashboard.pendingAllocations}
                      retryingId={retryingAllocId}
                      onRetry={isAdmin ? handleRetryAllocation : undefined}
                    />
                  </CardContent>
                </Card>
              )}

              {activeTab === "notifications" && (
                <Card>
                  <CardHeader>
                    <CardTitle>Notification Delivery & Recovery</CardTitle>
                    <CardDescription>
                      Track provider lead notifications and retry failed deliveries without
                      duplicating lead assignments.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <NotificationsTable
                      items={dashboard.notifications}
                      retryingId={retryingNotifId}
                      onRetry={isAdmin ? handleRetryNotification : undefined}
                    />
                  </CardContent>
                </Card>
              )}

              {activeTab === "subscriptions" && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {dashboard.providers.map((provider) => {
                      const latestSub = dashboard.subscriptions.find(
                        (s) => s.providerId === provider.id
                      );
                      return (
                        <SubscriptionCard
                          key={provider.id}
                          provider={provider}
                          latestSubscription={latestSub}
                          subscribing={subscribingProviderId === provider.id}
                          onSubscribe={handleSubscribe}
                        />
                      );
                    })}
                  </div>

                  <Card>
                    <CardHeader>
                      <CardTitle>Subscription & Payment Event History</CardTitle>
                      <CardDescription>
                        Webhook-verified payment transactions and idempotency audit log
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                      {dashboard.subscriptions.length === 0 ? (
                        <EmptyState
                          title="No subscription requests yet"
                          description="Click Subscribe on any provider card above to create a pending payment request."
                        />
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full min-w-[700px] text-left text-sm">
                            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                              <tr>
                                <th className="px-4 py-3">Payment Ref</th>
                                <th className="px-4 py-3">Provider</th>
                                <th className="px-4 py-3">Subscription</th>
                                <th className="px-4 py-3">Payment</th>
                                <th className="px-4 py-3">Subscribed At</th>
                                <th className="px-4 py-3">Webhook Event</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {dashboard.subscriptions.map((sub) => (
                                <tr key={sub.id} className="hover:bg-slate-50">
                                  <td className="px-4 py-3 font-mono text-xs font-semibold">
                                    {sub.paymentReference}
                                  </td>
                                  <td className="px-4 py-3 font-medium">{sub.providerName}</td>
                                  <td className="px-4 py-3">
                                    <StatusBadge status={sub.subscriptionStatus} />
                                  </td>
                                  <td className="px-4 py-3">
                                    <StatusBadge status={sub.paymentStatus} />
                                  </td>
                                  <td className="px-4 py-3 text-xs text-slate-600">
                                    {formatDate(sub.subscribedAt)}
                                  </td>
                                  <td className="px-4 py-3 font-mono text-xs text-slate-500">
                                    {sub.webhookEventId || "Awaiting webhook"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {dashboard.paymentEvents.length > 0 && (
                        <div>
                          <h3 className="mb-2 text-sm font-semibold text-slate-900">
                            Webhook Audit Log
                          </h3>
                          <div className="overflow-x-auto rounded-lg border border-slate-200">
                            <table className="w-full min-w-[680px] text-left text-xs">
                              <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-600">
                                <tr>
                                  <th className="px-4 py-2.5">Event ID</th>
                                  <th className="px-4 py-2.5">Provider</th>
                                  <th className="px-4 py-2.5">Type</th>
                                  <th className="px-4 py-2.5">Result</th>
                                  <th className="px-4 py-2.5">Message</th>
                                  <th className="px-4 py-2.5">Timestamp</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {dashboard.paymentEvents.map((ev) => (
                                  <tr key={ev.id}>
                                    <td className="px-4 py-2.5 font-mono">{ev.eventId}</td>
                                    <td className="px-4 py-2.5">{ev.providerName}</td>
                                    <td className="px-4 py-2.5">{ev.eventType}</td>
                                    <td className="px-4 py-2.5">
                                      <StatusBadge status={ev.status} />
                                    </td>
                                    <td className="px-4 py-2.5 text-slate-600">{ev.message}</td>
                                    <td className="px-4 py-2.5 text-slate-500">
                                      {formatDate(ev.createdAt)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      <NotificationToast toasts={toasts} onDismiss={dismissToast} />
    </DashboardLayout>
  );
}
