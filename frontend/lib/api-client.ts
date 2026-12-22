import { API_TIMEOUT_MS } from "@/lib/constants";
import type { ApiResponse } from "@/types/api";

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  timeoutMs?: number;
  params?: Record<string, string | number | boolean | undefined | null>;
}

const getBaseUrl = (): string => {
  if (typeof window !== "undefined") return "";
  const backendUrl = process.env.BACKEND_URL ||
    (process.env.VERCEL ? undefined : "http://127.0.0.1:4000");
  if (!backendUrl) throw new Error("Backend service is unavailable");
  return backendUrl.replace(/\/+$/, "");
};

function buildUrl(
  path: string,
  params?: Record<string, string | number | boolean | undefined | null>
): string {
  const base = getBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${base}${normalizedPath}`, typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");

  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    });
  }

  return typeof window !== "undefined" ? `${url.pathname}${url.search}` : url.toString();
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, timeoutMs = API_TIMEOUT_MS, params, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(buildUrl(path, params), {
      ...rest,
      credentials: "include",
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const payload = isJson ? ((await response.json()) as ApiResponse<T> & Record<string, unknown>) : null;

    if (!response.ok) {
      const errorMessage =
        payload?.error ||
        (typeof payload?.message === "string" ? payload.message : null) ||
        `Request failed with status ${response.status}`;
      throw new ApiError(errorMessage, response.status, payload?.code, payload?.details);
    }

    if (payload && typeof payload === "object" && "success" in payload) {
      if (!payload.success) {
        throw new ApiError(
          payload.error || "Operation failed",
          response.status,
          payload.code,
          payload.details
        );
      }
      return payload.data as T;
    }

    return payload as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError("Request timed out. Please try again.", 408, "TIMEOUT");
    }
    throw new ApiError(
      err instanceof Error ? err.message : "Network error occurred",
      0,
      "NETWORK_ERROR"
    );
  } finally {
    clearTimeout(timer);
  }
}

export const apiClient = {
  get: <T>(path: string, params?: RequestOptions["params"], options?: Omit<RequestOptions, "params" | "method">) =>
    apiRequest<T>(path, { ...options, method: "GET", params }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body" | "method">) =>
    apiRequest<T>(path, { ...options, method: "POST", body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body" | "method">) =>
    apiRequest<T>(path, { ...options, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body" | "method">) =>
    apiRequest<T>(path, { ...options, method: "PATCH", body }),
  delete: <T>(path: string, options?: Omit<RequestOptions, "method">) =>
    apiRequest<T>(path, { ...options, method: "DELETE" }),
};
