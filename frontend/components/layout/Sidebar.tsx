"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FilePlus2,
  FlaskConical,
  LogOut,
  ShieldCheck,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AuthUser } from "@/types/api";

interface SidebarProps {
  user: AuthUser | null;
  open: boolean;
  onClose: () => void;
  onLogout: () => void;
}

export function Sidebar({ user, open, onClose, onLogout }: SidebarProps) {
  const pathname = usePathname();

  const navItems = [
    {
      href: "/dashboard",
      label: "Provider Dashboard",
      icon: LayoutDashboard,
      visible: true,
    },
    {
      href: "/request-service",
      label: "Enquiry Form",
      icon: FilePlus2,
      visible: true,
    },
    {
      href: "/test-tools",
      label: "Assessment Test Tools",
      icon: FlaskConical,
      visible: user?.role === "admin",
    },
  ];

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/20 backdrop-blur-[1px] lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white text-slate-700 transition-transform duration-200 lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-700 text-white font-bold text-sm shadow-sm">
              P
            </div>
            <div>
              <span className="text-base font-semibold tracking-tight text-slate-900">Prowider</span>
              <p className="text-[11px] text-slate-500">Lead Distribution</p>
            </div>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-100"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  )}
                >
                  <Icon className={cn("h-4 w-4 shrink-0", active && "text-blue-700")} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
        </nav>

        <div className="border-t border-slate-200 p-4">
          {user && (
            <div className="mb-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-blue-700 shrink-0" />
                <p className="truncate text-xs font-semibold text-slate-900">{user.name}</p>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">{user.email}</p>
              <span className="mt-1.5 inline-block rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-blue-700">
                {user.role}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
