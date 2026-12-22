"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiClient, ApiError } from "@/lib/api-client";
import type { AuthUser } from "@/types/api";

export function useAuth(options?: {
  requireAuth?: boolean;
  requireAdmin?: boolean;
}) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const checkSession = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.get<{ user: AuthUser }>("/api/auth/me");
      setUser(data.user);
      if (options?.requireAdmin && data.user.role !== "admin") {
        router.replace("/unauthorized");
      }
    } catch (err) {
      setUser(null);
      if (options?.requireAuth || options?.requireAdmin) {
        if (err instanceof ApiError && err.status === 403) {
          router.replace("/unauthorized");
        } else {
          router.replace("/login");
        }
      }
    } finally {
      setLoading(false);
    }
  }, [options?.requireAdmin, options?.requireAuth, router]);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const logout = useCallback(async () => {
    try {
      await apiClient.post("/api/auth/logout");
    } finally {
      setUser(null);
      router.replace("/login");
    }
  }, [router]);

  return { user, loading, logout, refresh: checkSession };
}
