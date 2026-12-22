"use client";

import { Menu, Radio } from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { ConnectionState } from "@/hooks/use-realtime";

interface HeaderProps {
  title: string;
  subtitle?: string;
  connectionStatus?: ConnectionState;
  onMenuClick: () => void;
  actions?: React.ReactNode;
}

export function Header({
  title,
  subtitle,
  connectionStatus,
  onMenuClick,
  actions,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-lg font-semibold text-slate-900 sm:text-xl">{title}</h1>
          {subtitle && <p className="text-xs text-slate-500 sm:text-sm">{subtitle}</p>}
        </div>
      </div>

      <div className="flex items-center gap-3">
        {connectionStatus && (
          <div className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-600 sm:flex">
            <Radio
              className={`h-3.5 w-3.5 ${
                (connectionStatus === "connected" || connectionStatus === "polling")
                  ? "text-emerald-600"
                  : connectionStatus === "reconnecting"
                  ? "text-amber-500"
                  : "text-slate-400"
              }`}
            />
            <span>Updates:</span>
            <StatusBadge status={connectionStatus} />
          </div>
        )}
        {actions}
      </div>
    </header>
  );
}
