"use client";

import { useRef, useState } from "react";
import type { DriveImage } from "@/types/drive";
import dynamic from "next/dynamic";
const DownloadDialog = dynamic(() => import("./DownloadDialog").then((m) => m.DownloadDialog));

interface SelectionBarProps {
  selectedIds: string[];
 images?: DriveImage[];
  totalCount: number;
  rawEndpointBase: string;
  onSelectAll: () => void;
  onClear: () => void;
}

export function SelectionBar({
  selectedIds, images,
  totalCount,
  rawEndpointBase,
  onSelectAll,
  onClear,
}: SelectionBarProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  // a11y: 다이얼로그가 닫힐 때 포커스를 다운로드 트리거 버튼으로 복귀시키기 위한 ref
  const downloadButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <div className="flex flex-wrap gap-3 items-center justify-between border-t border-zinc-200 bg-white px-4 py-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {selectedIds.length}개 선택됨
          </span>
          <button
            onClick={onSelectAll}
            className="text-xs text-blue-600 hover:underline"
          >
            불러온 {totalCount}개 선택
          </button>
          <button
            onClick={onClear}
            className="text-xs text-zinc-600 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            선택 해제
          </button>
        </div>
        <button
          ref={downloadButtonRef}
          onClick={() => setIsDialogOpen(true)}
          className="rounded-full bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          다운로드
        </button>
      </div>

      {isDialogOpen && (
        <DownloadDialog
          selectedIds={selectedIds}
 images={images}
          rawEndpointBase={rawEndpointBase}
          onClose={() => setIsDialogOpen(false)}
          triggerRef={downloadButtonRef}
        />
      )}
    </>
  );
}
