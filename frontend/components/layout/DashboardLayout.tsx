"use client";

import { useState } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import type { AuthUser } from "@/types/api";
import type { ConnectionState } from "@/hooks/use-realtime";

interface DashboardLayoutProps {
  title: string;
  subtitle?: string;
  user: AuthUser | null;
  connectionStatus?: ConnectionState;
  onLogout: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function DashboardLayout({
  title,
  subtitle,
  user,
  connectionStatus,
  onLogout,
  actions,
  children,
}: DashboardLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        user={user}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={onLogout}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          title={title}
          subtitle={subtitle}
          connectionStatus={connectionStatus}
          onMenuClick={() => setSidebarOpen(true)}
          actions={actions}
        />
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
