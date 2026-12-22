"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import type { PaginatedLeadsResponse } from "@/types/api";

export interface LeadsFilterState {
  search: string;
  service: string;
  providerId: string;
  date: string;
  page: number;
  limit: number;
}

export function useLeads(enabled = true) {
  const [filters, setFilters] = useState<LeadsFilterState>({
    search: "",
    service: "all",
    providerId: "all",
    date: "",
    page: 1,
    limit: 10,
  });

  const [data, setData] = useState<PaginatedLeadsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLeads = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await apiClient.get<PaginatedLeadsResponse>("/api/leads", {
          search: filters.search,
          service: filters.service,
          providerId: filters.providerId,
          date: filters.date,
          page: filters.page,
          limit: filters.limit,
        });
        setData(res);
      } catch (err) {
        const message =
          err instanceof ApiError ? err.message : "Failed to load leads";
        setError(message);
      } finally {
        setLoading(false);
      }
    },
    [filters]
  );

  useEffect(() => {
    if (enabled) {
      fetchLeads();
    }
  }, [enabled, fetchLeads]);

  const updateFilters = useCallback((patch: Partial<LeadsFilterState>) => {
    setFilters((prev) => ({
      ...prev,
      ...patch,
      page: patch.page !== undefined ? patch.page : 1,
    }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters({
      search: "",
      service: "all",
      providerId: "all",
      date: "",
      page: 1,
      limit: 10,
    });
  }, []);

  return {
    data,
    loading,
    error,
    filters,
    updateFilters,
    resetFilters,
    refresh: fetchLeads,
  };
}
