"use client";

import { cn } from "@/lib/utils";

interface LoadingSkeletonProps {
  rows?: number;
  className?: string;
}

export function LoadingSkeleton({ rows = 4, className }: LoadingSkeletonProps) {
  return (
    <div className={cn("space-y-3", className)} aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 w-full animate-pulse rounded-md bg-slate-200/70" />
      ))}
    </div>
  );
}

export function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="h-40 animate-pulse rounded-lg border border-slate-200 bg-white p-5"
        >
          <div className="h-4 w-1/2 rounded bg-slate-200" />
          <div className="mt-4 h-7 w-1/3 rounded bg-slate-200" />
          <div className="mt-4 h-2 w-full rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}
