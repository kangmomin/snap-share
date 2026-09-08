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
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md border-2 ${checked ? "border-blue-500 bg-blue-600 text-white" : "border-white bg-black/50 text-white"} ${className}`}
    >
      <Check
        size={24}
        aria-hidden="true"
        className={checked ? "" : "invisible"}
      />
    </button>
  );
}
