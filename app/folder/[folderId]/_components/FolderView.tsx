"use client";

import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { DriveImage, ListImagesResult } from "@/lib/drive";
import { GridView } from "./GridView";
import { ReelsView } from "./ReelsView";
import { SelectionBar } from "./SelectionBar";

interface FolderViewProps {
  folderId: string;
}

type ViewMode = "grid" | "reels";

async function fetchImages(
  folderId: string,
  pageToken?: string
): Promise<ListImagesResult> {
  const params = new URLSearchParams({ folderId });
  if (pageToken) params.set("pageToken", pageToken);

  const res = await fetch(`/api/files?${params}`);
  if (!res.ok) {
    const body = (await res.json()) as { error?: string };
    throw new Error(body.error ?? "Failed to fetch images");
  }
  return res.json() as Promise<ListImagesResult>;
}

export function FolderView({ folderId }: FolderViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reelsIndex, setReelsIndex] = useState(0);

  const { data, isLoading, isError, error, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery({
      queryKey: ["folder-images", folderId],
      queryFn: ({ pageParam }) =>
        fetchImages(folderId, pageParam as string | undefined),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (lastPage) => lastPage.nextPageToken ?? undefined,
    });

  const allImages: DriveImage[] = data?.pages.flatMap((p) => p.images) ?? [];

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function bulkSelect(ids: string[]) {
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  }

  function selectAll() {
    setSelected(new Set(allImages.map((img) => img.id)));
  }

  function clearSelection() {
    setSelected(new Set());
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center p-8">
        <p className="text-red-500 font-medium">이미지를 불러오지 못했습니다</p>
        <p className="text-sm text-zinc-500">{(error as Error).message}</p>
      </div>
    );
  }

  if (allImages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center p-8">
        <p className="text-zinc-500">이 폴더에는 이미지가 없습니다</p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      {/* 상단 탭 */}
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        <div className="flex gap-2">
          <button
            onClick={() => setViewMode("grid")}
            className={`rounded px-3 py-1 text-sm transition-colors ${
              viewMode === "grid"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            그리드
          </button>
          <button
            onClick={() => setViewMode("reels")}
            className={`rounded px-3 py-1 text-sm transition-colors ${
              viewMode === "reels"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            릴스
          </button>
        </div>
        <span className="text-xs text-zinc-400">
          {allImages.length}개 이미지
          {hasNextPage ? " (더 있음)" : ""}
        </span>
      </div>

      {/* 본문 */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {viewMode === "grid" ? (
          <GridView
            images={allImages}
            selected={selected}
            onToggleSelect={toggleSelect}
            onBulkSelect={bulkSelect}
            onLoadMore={fetchNextPage}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            onOpenReels={(index) => {
              setReelsIndex(index);
              setViewMode("reels");
            }}
          />
        ) : (
          <ReelsView
            images={allImages}
            initialIndex={reelsIndex}
            selected={selected}
            onToggleSelect={toggleSelect}
            onLoadMore={fetchNextPage}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
          />
        )}
      </div>

      {/* 선택 바 */}
      {selected.size > 0 && (
        <SelectionBar
          selectedIds={[...selected]}
          totalCount={allImages.length}
          onSelectAll={selectAll}
          onClear={clearSelection}
        />
      )}
    </div>
  );
}

function LoadingSpinner() {
  return (
    <div
      className="h-10 w-10 animate-spin rounded-full border-4 border-zinc-300 border-t-zinc-700"
      role="status"
      aria-label="로딩 중"
    />
  );
}
