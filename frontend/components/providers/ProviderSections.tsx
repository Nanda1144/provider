"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Inbox, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/common/StatusBadge";
import { QuotaProgress } from "@/components/common/QuotaProgress";
import { SearchBar } from "@/components/common/SearchBar";
import { FilterDropdown } from "@/components/common/FilterDropdown";
import { Pagination } from "@/components/common/Pagination";
import { SERVICE_OPTIONS } from "@/lib/constants";
import { formatDate } from "@/lib/utils";
import type { DashboardProvider } from "@/types/provider";

const LEADS_PER_PAGE = 4;

interface ProviderSectionsProps {
  providers: DashboardProvider[];
}

export function ProviderSections({ providers }: ProviderSectionsProps) {
  const [search, setSearch] = useState("");
  const [service, setService] = useState("all");
  const [pages, setPages] = useState<Record<string, number>>({});

  useEffect(() => {
    setPages({});
  }, [search, service]);

  const normalizedSearch = search.trim().toLowerCase();

  const providerRows = useMemo(
    () =>
      providers.map((provider) => {
        const leads = provider.leads.filter((lead) => {
          if (service !== "all" && lead.serviceType !== service) return false;
          if (!normalizedSearch) return true;
          const haystack = [
            lead.leadCode,
            lead.customerName,
            lead.mobileNumber,
            lead.city,
            lead.serviceType,
            lead.description,
          ];
          return haystack.some((value) => value.toLowerCase().includes(normalizedSearch));
        });
        return { provider, leads };
      }),
    [providers, normalizedSearch, service]
  );

  const totalReceived = providers.reduce((sum, provider) => sum + provider.leads.length, 0);
  const totalMatching = providerRows.reduce((sum, row) => sum + row.leads.length, 0);
  const filtersActive = Boolean(normalizedSearch) || service !== "all";

  const resetProviderFilters = () => {
    setSearch("");
    setService("all");
  };

  return (
    <section className="space-y-4" aria-labelledby="provider-dashboards-heading">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle id="provider-dashboards-heading" className="text-base">
                Provider Dashboards — Quotas & Received Leads
              </CardTitle>
              <CardDescription>
                Every provider section shows its monthly quota, total leads received, remaining
                quota, and the full list of received leads with search, service filtering, and
                pagination.
              </CardDescription>
            </div>
            <Badge variant="info">{providers.length} Providers</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_220px_auto]">
            <SearchBar
              value={search}
              onChange={setSearch}
              placeholder="Search received leads by customer, mobile, city, service, description or lead code..."
            />
            <FilterDropdown
              value={service}
              onChange={setService}
              options={[
                { value: "all", label: "All Services" },
                ...SERVICE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: option.label,
                })),
              ]}
            />
            <div className="flex items-center">
              {filtersActive && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10 w-full md:w-auto"
                  onClick={resetProviderFilters}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Filters
                </Button>
              )}
            </div>
          </div>
          <p className="text-xs text-slate-500" aria-live="polite">
            {filtersActive
              ? `Showing ${totalMatching} of ${totalReceived} received leads across ${providers.length} providers.`
              : `Showing all ${totalReceived} received leads across ${providers.length} providers.`}
          </p>
        </CardContent>
      </Card>

      {providerRows.map(({ provider, leads }) => {
        const totalPages = Math.max(1, Math.ceil(leads.length / LEADS_PER_PAGE));
        const currentPage = Math.min(pages[provider.id] ?? 1, totalPages);
        const startIndex = (currentPage - 1) * LEADS_PER_PAGE;
        const visibleLeads = leads.slice(startIndex, startIndex + LEADS_PER_PAGE);

        return (
          <Card
            key={provider.id}
            id={`provider-section-${provider.providerCode}`}
            data-testid={`provider-section-${provider.providerCode}`}
          >
            <CardHeader className="pb-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {provider.providerCode}
                    </span>
                    <StatusBadge status={provider.isActive ? "active" : "inactive"} />
                  </div>
                  <CardTitle className="mt-1 text-lg">{provider.name}</CardTitle>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {provider.servicesOffered.map((offered) => (
                      <Badge key={offered} variant="info">
                        {offered}
                      </Badge>
                    ))}
                  </div>
                </div>
                <Link
                  href={`/providers/${provider.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                >
                  View provider detail
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Monthly Quota
                  </p>
                  <p
                    className="mt-1 text-xl font-semibold text-slate-900"
                    data-testid={`provider-${provider.providerCode}-monthly-quota`}
                  >
                    {provider.monthlyQuota}
                  </p>
                </div>
                <div className="rounded-md border border-blue-100 bg-blue-50/60 px-3 py-2.5">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-blue-700">
                    Total Leads Received
                  </p>
                  <p
                    className="mt-1 text-xl font-semibold text-blue-800"
                    data-testid={`provider-${provider.providerCode}-leads-received`}
                  >
                    {provider.leadsReceived}
                  </p>
                </div>
                <div className="rounded-md border border-emerald-100 bg-emerald-50/60 px-3 py-2.5">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-emerald-700">
                    Remaining Quota
                  </p>
                  <p
                    className="mt-1 text-xl font-semibold text-emerald-800"
                    data-testid={`provider-${provider.providerCode}-remaining-quota`}
                  >
                    {provider.remainingQuota}
                  </p>
                </div>
              </div>

              <QuotaProgress received={provider.leadsReceived} quota={provider.monthlyQuota} />

              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Received Leads ({leads.length}
                    {filtersActive ? ` matching of ${provider.leads.length}` : ""})
                  </h4>
                  {leads.length > 0 && (
                    <span className="text-xs text-slate-500">
                      Page {currentPage} of {totalPages} · Newest first
                    </span>
                  )}
                </div>

                {provider.leads.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-sm text-slate-600">
                    <Inbox className="h-4 w-4 text-slate-400" />
                    No leads have been received by this provider yet.
                  </div>
                ) : leads.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-sm text-slate-600">
                    <Inbox className="h-4 w-4 text-slate-400" />
                    No received leads for this provider match the current search or service
                    filter.
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full min-w-[860px] text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                          <tr>
                            <th className="px-4 py-2.5">Customer Name</th>
                            <th className="px-4 py-2.5">Mobile Number</th>
                            <th className="px-4 py-2.5">City</th>
                            <th className="px-4 py-2.5">Service Type</th>
                            <th className="px-4 py-2.5 max-w-xs">Description</th>
                            <th className="px-4 py-2.5">Date Received</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {visibleLeads.map((lead) => (
                            <tr key={lead.allocationId} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5">
                                <p className="font-medium text-slate-900">{lead.customerName}</p>
                                <p className="font-mono text-[11px] text-slate-500">
                                  {lead.leadCode}
                                </p>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                                {lead.mobileNumber}
                              </td>
                              <td className="px-4 py-2.5 text-slate-700">{lead.city}</td>
                              <td className="px-4 py-2.5">
                                <Badge variant="info">{lead.serviceType}</Badge>
                              </td>
                              <td className="max-w-xs px-4 py-2.5 text-xs text-slate-600">
                                {lead.description}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-600">
                                {formatDate(lead.assignedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-3">
                      <Pagination
                        page={currentPage}
                        totalPages={totalPages}
                        total={leads.length}
                        onPageChange={(page) =>
                          setPages((prev) => ({ ...prev, [provider.id]: page }))
                        }
                      />
                    </div>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
