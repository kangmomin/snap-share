"use client";

import { useRef, useState } from "react";
import { Download } from "lucide-react";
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
        <div className="mx-3 mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl border border-zinc-200/80 bg-white/85 py-1.5 pr-1.5 pl-4 shadow-lift backdrop-blur-md sm:mx-4 dark:border-zinc-800 dark:bg-zinc-900/85 dark:shadow-black/40">
          <div className="flex flex-wrap items-center gap-x-1 gap-y-0">
            <span className="mr-2 text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
              다운로드 대상 {selectedIds.length}개
            </span>
            <button onClick={onSelectAll} className="link px-2 text-xs">
              불러온 {totalCount}개 선택
            </button>
            <button onClick={onClear} className="btn btn-ghost px-3 text-xs">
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
            className="btn btn-primary ml-auto"
          >
            <Download className="size-4" aria-hidden="true" />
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
