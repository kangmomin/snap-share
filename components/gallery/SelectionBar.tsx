"use client";

import { useRef, useState } from "react";
import type { DriveImage } from "@/types/drive";
import dynamic from "next/dynamic";
const DownloadDialog = dynamic(() =>
  import("./DownloadDialog").then((m) => m.DownloadDialog),
);

interface SelectionBarProps {
  selectedIds: string[];
  images?: DriveImage[];
  totalCount: number;
  rawEndpointBase: string;
  onSelectAll: () => void;
  onClear: () => void;
}

export function SelectionBar({
  selectedIds,
  images,
  totalCount,
  rawEndpointBase,
  onSelectAll,
  onClear,
}: SelectionBarProps) {
  const [download, setDownload] = useState<{
    ids: string[];
    images?: DriveImage[];
  } | null>(null);
  const [minimized, setMinimized] = useState(false);
  const downloadButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      {(selectedIds.length > 0 || download) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-white px-4 py-3 shadow-lg dark:bg-zinc-950">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium">
              다운로드 대상 {selectedIds.length}개
            </span>
            <button
              onClick={onSelectAll}
              className="min-h-11 text-xs text-blue-600 hover:underline"
            >
              불러온 {totalCount}개 선택
            </button>
            <button
              onClick={onClear}
              className="min-h-11 text-xs text-zinc-500"
            >
              선택 해제
            </button>
          </div>
          <button
            ref={downloadButtonRef}
            onClick={() => {
              if (!download)
                setDownload({
                  ids: [...selectedIds],
                  images: images ? [...images] : undefined,
                });
              setMinimized(false);
            }}
            className="min-h-11 rounded-full bg-blue-600 px-4 text-sm font-medium text-white"
          >
            {download ? "다운로드 상세" : "다운로드"}
          </button>
        </div>
      )}
      {download && (
        <DownloadDialog
          selectedIds={download.ids}
          images={download.images}
          rawEndpointBase={rawEndpointBase}
          onClose={() => {
            setDownload(null);
            setMinimized(false);
          }}
          triggerRef={downloadButtonRef}
          minimized={minimized}
          onMinimizedChange={setMinimized}
        />
      )}
    </>
  );
}
