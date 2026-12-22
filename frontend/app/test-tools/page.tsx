"use client";

import { useState } from "react";
import {
  Zap,
  Layers,
  Flame,
  CheckCircle2,
  XCircle,
  CopyCheck,
  ShieldAlert,
  BarChart3,
  Clock,
  RefreshCw,
  MailWarning,
} from "lucide-react";
import { apiClient, ApiError } from "@/lib/api-client";
import { BULK_REQUEST_TIMEOUT_MS } from "@/lib/constants";
import { formatDate } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { TestActionButton } from "@/components/testing/TestActionButton";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingSkeleton } from "@/components/common/LoadingSkeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { NotificationRecord, PendingAllocation } from "@/types/lead";

interface BulkVerification {
  allInvariantsHeld: boolean;
  persistedLeads: number;
  uniqueLeadKeys: number;
  duplicateLeadKeys: number;
  totalAssignments: number;
  duplicateAssignments: number;
  partialLeads: number;
  pendingWithoutRecovery: number;
  overQuotaProviders: number;
  maxOverQuota: number;
}

interface BulkLeadResponse {
  batchTag: string;
  requested: number;
  allocatedCount: number;
  pendingCount: number;
  failedCount: number;
  verification: BulkVerification;
}

interface ActivityLogItem {
  id: string;
  action: string;
  success: boolean;
  timestamp: string;
  summary: string;
  response: unknown;
}

export default function TestToolsPage() {
  const { user, loading: authLoading, logout } = useAuth({
    requireAuth: true,
    requireAdmin: true,
  });

  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [latestResponse, setLatestResponse] = useState<{
    action: string;
    success: boolean;
    data: unknown;
  } | null>(null);
  const [history, setHistory] = useState<ActivityLogItem[]>([]);

  const runAction = async (
    actionKey: string,
    actionLabel: string,
    fn: () => Promise<{ summary: string; data: unknown }>
  ) => {
    if (runningAction) return;
    setRunningAction(actionKey);
    try {
      const result = await fn();
      setLatestResponse({ action: actionLabel, success: true, data: result.data });
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          action: actionLabel,
          success: true,
          timestamp: new Date().toISOString(),
          summary: result.summary,
          response: result.data,
        },
        ...prev,
      ]);
    } catch (err) {
      const errorPayload =
        err instanceof ApiError
          ? { error: err.message, status: err.status, code: err.code }
          : { error: err instanceof Error ? err.message : "Unknown error" };
      setLatestResponse({ action: actionLabel, success: false, data: errorPayload });
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          action: actionLabel,
          success: false,
          timestamp: new Date().toISOString(),
          summary: errorPayload.error,
          response: errorPayload,
        },
        ...prev,
      ]);
    } finally {
      setRunningAction(null);
    }
  };

  if (authLoading || !user || user.role !== "admin") {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  return (
    <DashboardLayout
      title="Assessment Testing Panel"
      subtitle="Admin-only verification controls for concurrency, webhooks, quotas, and error recovery"
      user={user}
      onLogout={logout}
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <TestActionButton
            label="Generate 1 Test Lead"
            description="Creates and distributes a single test enquiry across 3 eligible providers."
            icon={Zap}
            variant="default"
            loading={runningAction === "one-lead"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("one-lead", "Generate 1 Test Lead", async () => {
                const data = await apiClient.post<{
                  lead: { leadCode: string };
                  distributionStatus: string;
                  assignedProviders: string[];
                }>("/api/test/generate-lead");
                return {
                  summary: `${data.lead.leadCode}: ${data.distributionStatus} (${data.assignedProviders.join(", ")})`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="Generate 10 Simultaneous"
            description="Dispatches 10 concurrent leads and verifies DB invariants: no duplicates, no partial allocations, and quota limits."
            icon={Layers}
            loading={runningAction === "bulk-10"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("bulk-10", "Generate 10 Simultaneous Leads", async () => {
                const data = await apiClient.post<BulkLeadResponse>(
                  "/api/test/generate-bulk",
                  { count: 10 },
                  { timeoutMs: BULK_REQUEST_TIMEOUT_MS }
                );
                return {
                  summary: `Allocated ${data.allocatedCount}/10, Pending ${data.pendingCount}, Failed ${data.failedCount} · Invariants ${data.verification.allInvariantsHeld ? "OK" : "FAILED"}`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="Generate 20 Simultaneous"
            description="Stress-tests DB constraints & concurrency with 20 parallel lead requests and database-level invariant checks."
            icon={Flame}
            loading={runningAction === "bulk-20"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("bulk-20", "Generate 20 Simultaneous Leads", async () => {
                const data = await apiClient.post<BulkLeadResponse>(
                  "/api/test/generate-bulk",
                  { count: 20 },
                  { timeoutMs: BULK_REQUEST_TIMEOUT_MS }
                );
                return {
                  summary: `Allocated ${data.allocatedCount}/20, Pending ${data.pendingCount}, Failed ${data.failedCount} · Invariants ${data.verification.allInvariantsHeld ? "OK" : "FAILED"}`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="Simulate Payment Success"
            description="Sends signed payment.success webhook to activate subscription & reset quota to 10."
            icon={CheckCircle2}
            loading={runningAction === "pay-ok"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("pay-ok", "Simulate Successful Payment", async () => {
                const data = await apiClient.post<{
                  eventId: string;
                  webhookStatus: number;
                }>("/api/test/payment-success", { providerCode: "PROV-001" });
                return {
                  summary: `Webhook HTTP ${data.webhookStatus} (${data.eventId})`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="Simulate Payment Failed"
            description="Sends signed payment.failed webhook; records failure and leaves quota unchanged."
            icon={XCircle}
            loading={runningAction === "pay-fail"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("pay-fail", "Simulate Failed Payment", async () => {
                const data = await apiClient.post<{
                  eventId: string;
                  webhookStatus: number;
                }>("/api/test/payment-failed", { providerCode: "PROV-002" });
                return {
                  summary: `Failed payment recorded (HTTP ${data.webhookStatus})`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="Duplicate Webhook Event"
            description="Replays a processed eventId to verify idempotency rejects duplicate quota resets."
            icon={CopyCheck}
            loading={runningAction === "dup-webhook"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("dup-webhook", "Trigger Duplicate Webhook", async () => {
                const data = await apiClient.post<{
                  replayedEventId: string;
                  httpStatus: number;
                  rejectedDuplicate: boolean;
                }>("/api/test/duplicate-webhook");
                return {
                  summary: `Replay ${data.replayedEventId} -> HTTP ${data.httpStatus} (duplicate=${data.rejectedDuplicate})`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="Invalid Webhook Signature"
            description="Sends a forged HMAC signature to verify 401 rejection."
            icon={ShieldAlert}
            variant="destructive"
            loading={runningAction === "bad-sig"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("bad-sig", "Test Invalid Webhook Signature", async () => {
                const data = await apiClient.post<{
                  httpStatus: number;
                  rejectedInvalidSignature: boolean;
                }>("/api/test/invalid-signature");
                return {
                  summary: `Invalid signature -> HTTP ${data.httpStatus} (rejected=${data.rejectedInvalidSignature})`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="View Provider Quotas"
            description="Fetches live monthly quota, received count, and remaining capacity."
            icon={BarChart3}
            loading={runningAction === "quotas"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("quotas", "View Provider Quotas", async () => {
                const data = await apiClient.get<{ quotas: unknown[] }>("/api/test/quotas");
                return {
                  summary: `Loaded quotas for ${data.quotas.length} providers`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="View Pending Allocations"
            description="Lists leads queued as pending_allocation due to quota/status rules."
            icon={Clock}
            loading={runningAction === "pending"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("pending", "View Pending Allocations", async () => {
                const data = await apiClient.get<{
                  pendingAllocations: PendingAllocation[];
                }>("/api/allocations/pending");
                return {
                  summary: `${data.pendingAllocations.length} pending allocations found`,
                  data,
                };
              })
            }
          />

          <TestActionButton
            label="Retry Failed Allocations"
            description="Retries the oldest pending lead allocation via backend distribution engine."
            icon={RefreshCw}
            loading={runningAction === "retry-alloc"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("retry-alloc", "Retry Failed Allocations", async () => {
                const pending = await apiClient.get<{
                  pendingAllocations: PendingAllocation[];
                }>("/api/allocations/pending");
                if (pending.pendingAllocations.length === 0) {
                  return { summary: "No pending allocations to retry", data: pending };
                }
                const target = pending.pendingAllocations[0];
                const res = await apiClient.post<{ message: string }>(
                  `/api/allocations/${target.id}/retry`
                );
                return { summary: res.message, data: res };
              })
            }
          />

          <TestActionButton
            label="Retry Failed Notifications"
            description="Retries failed provider notifications (or simulates one first if none failed)."
            icon={MailWarning}
            loading={runningAction === "retry-notif"}
            disabled={Boolean(runningAction)}
            onClick={() =>
              runAction("retry-notif", "Retry Failed Notifications", async () => {
                const list = await apiClient.get<{
                  notifications: NotificationRecord[];
                }>("/api/notifications");
                let failed = list.notifications.filter((n) => n.status === "failed");

                if (failed.length === 0) {
                  await apiClient.post("/api/test/generate-lead", {
                    simulateNotificationFailure: true,
                  });
                  const refreshed = await apiClient.get<{
                    notifications: NotificationRecord[];
                  }>("/api/notifications");
                  failed = refreshed.notifications.filter((n) => n.status === "failed");
                }

                if (failed.length === 0) {
                  return { summary: "No failed notifications found", data: list };
                }

                const res = await apiClient.post<{ message: string }>(
                  `/api/notifications/${failed[0].id}/retry`
                );
                return { summary: res.message, data: res };
              })
            }
          />
        </div>

        {/* Latest API Response Viewer */}
        {latestResponse && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Latest API Response: {latestResponse.action}</CardTitle>
                <StatusBadge status={latestResponse.success ? "succeeded" : "failed"} />
              </div>
            </CardHeader>
            <CardContent>
              <pre className="max-h-72 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                {JSON.stringify(latestResponse.data, null, 2)}
              </pre>
            </CardContent>
          </Card>
        )}

        {/* Testing Activity History */}
        <Card>
          <CardHeader>
            <CardTitle>Testing Activity History</CardTitle>
            <CardDescription>
              Timestamped execution log of test operations in this session
            </CardDescription>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <p className="text-sm text-slate-500">
                No test actions executed yet. Click any control above to inspect live backend
                responses.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-md border border-slate-200">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{item.action}</p>
                      <p className="text-xs text-slate-600">{item.summary}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-500">
                        {formatDate(item.timestamp)}
                      </span>
                      <StatusBadge status={item.success ? "succeeded" : "failed"} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
