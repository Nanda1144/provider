"use client";

import type { LucideIcon } from "lucide-react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface TestActionButtonProps {
  label: string;
  description: string;
  icon: LucideIcon;
  loading: boolean;
  disabled?: boolean;
  variant?: "default" | "outline" | "secondary" | "destructive";
  onClick: () => void;
}

export function TestActionButton({
  label,
  description,
  icon: Icon,
  loading,
  disabled,
  variant = "outline",
  onClick,
}: TestActionButtonProps) {
  return (
    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-blue-300">
      <div>
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Icon className="h-4 w-4 text-blue-700 shrink-0" />
          <span>{label}</span>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">{description}</p>
      </div>
      <Button
        variant={variant}
        size="sm"
        className="mt-4 w-full"
        disabled={loading || disabled}
        onClick={onClick}
      >
        {loading ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Executing...
          </>
        ) : (
          label
        )}
      </Button>
    </div>
  );
}
