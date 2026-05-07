"use client";

import { useState } from "react";
import DownloadDialog from "./DownloadDialog";

interface SelectionBarProps {
  selectedIds: string[];
  totalCount: number;
  onSelectAll: () => void;
  onClear: () => void;
}

export default function SelectionBar({
  selectedIds,
  totalCount,
  onSelectAll,
  onClear,
}: SelectionBarProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <div className="flex items-center justify-between border-t border-zinc-200 bg-white px-4 py-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {selectedIds.length}개 선택됨
          </span>
          <button
            onClick={onSelectAll}
            className="text-xs text-blue-600 hover:underline"
          >
            전체 선택 ({totalCount})
          </button>
          <button
            onClick={onClear}
            className="text-xs text-zinc-400 hover:text-zinc-600"
          >
            선택 해제
          </button>
        </div>
        <button
          onClick={() => setIsDialogOpen(true)}
          className="rounded-full bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          다운로드
        </button>
      </div>

      {isDialogOpen && (
        <DownloadDialog
          selectedIds={selectedIds}
          onClose={() => setIsDialogOpen(false)}
        />
      )}
    </>
  );
}
