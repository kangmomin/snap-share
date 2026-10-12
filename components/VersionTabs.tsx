"use client";

import { Layers } from "lucide-react";

export interface VersionTab {
  /** 기본 버전은 "" */
  id: string;
  name: string;
  hint?: string;
}

/** 셀렉 / n차 보정 버전 전환 탭 — 모바일에서는 가로 스크롤 */
export function VersionTabs({
  tabs,
  value,
  onChange,
  className = "",
}: {
  tabs: VersionTab[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  if (tabs.length < 2) return null;
  return (
    <div
      role="tablist"
      aria-label="버전"
      className={`flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] ${className}`}
    >
      <Layers
        aria-hidden="true"
        className="mr-1 hidden size-4 shrink-0 text-zinc-400 sm:block"
      />
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id || "primary"}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors ${
              active
                ? "bg-zinc-900 text-white shadow-sm dark:bg-white dark:text-zinc-900"
                : "bg-white text-zinc-600 ring-1 ring-zinc-200 ring-inset hover:bg-zinc-50 hover:text-zinc-900 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800 dark:hover:bg-zinc-800"
            }`}
          >
            {tab.name}
            {tab.hint && (
              <span
                className={`text-xs font-normal ${active ? "text-white/70 dark:text-zinc-500" : "text-zinc-400"}`}
              >
                {tab.hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
