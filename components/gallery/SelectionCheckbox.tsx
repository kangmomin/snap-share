"use client";

import { Check } from "lucide-react";

export function SelectionCheckbox({
  name,
  checked,
  forDownload,
  onToggle,
  className = "",
}: {
  name: string;
  checked: boolean;
  forDownload?: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={`${name} ${forDownload ? "다운로드 선택" : "선택"}`}
      title={forDownload ? "다운로드 대상 체크" : "일괄 작업·비교 대상 체크"}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={`group/check flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${className}`}
    >
      <span
        aria-hidden="true"
        className={`flex size-7 items-center justify-center rounded-lg border-2 shadow-sm transition-[background-color,border-color,transform] duration-150 motion-safe:group-active/check:scale-90 ${checked ? "border-brand-500 bg-brand-600 text-white shadow-brand-900/30" : "border-white/90 bg-black/35 text-white backdrop-blur-sm group-hover/check:bg-black/55"}`}
      >
        <Check
          size={18}
          strokeWidth={3}
          aria-hidden="true"
          className={checked ? "" : "invisible"}
        />
      </span>
    </button>
  );
}
