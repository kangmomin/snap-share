"use client";

import type { DriveImage } from "@/lib/drive";

interface GridViewProps {
  images: DriveImage[];
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onLoadMore: () => void;
  hasNextPage: boolean | undefined;
  isFetchingNextPage: boolean;
  onOpenReels: (index: number) => void;
}

export default function GridView({
  images,
  selected,
  onToggleSelect,
  onLoadMore,
  hasNextPage,
  isFetchingNextPage,
  onOpenReels,
}: GridViewProps) {
  return (
    <div className="grid grid-cols-2 gap-1 overflow-auto p-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {images.map((img, index) => (
        <GridItem
          key={img.id}
          image={img}
          isSelected={selected.has(img.id)}
          onToggleSelect={() => onToggleSelect(img.id)}
          onOpenReels={() => onOpenReels(index)}
        />
      ))}
      {hasNextPage && (
        <button
          onClick={onLoadMore}
          disabled={isFetchingNextPage}
          className="col-span-full mt-2 rounded py-2 text-sm text-zinc-500 hover:text-zinc-800 disabled:opacity-50"
        >
          {isFetchingNextPage ? "불러오는 중..." : "더 보기"}
        </button>
      )}
    </div>
  );
}

interface GridItemProps {
  image: DriveImage;
  isSelected: boolean;
  onToggleSelect: () => void;
  onOpenReels: () => void;
}

function GridItem({ image, isSelected, onToggleSelect, onOpenReels }: GridItemProps) {
  return (
    <div className="group relative aspect-square overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={image.thumbnailUrl}
        alt={image.name}
        className="h-full w-full object-cover transition-transform group-hover:scale-105"
        loading="lazy"
        onClick={onOpenReels}
      />
      {/* 선택 체크박스 */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onToggleSelect();
        }}
        aria-label={isSelected ? "선택 해제" : "선택"}
        className={`absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 transition-all ${
          isSelected
            ? "border-blue-500 bg-blue-500 text-white"
            : "border-white bg-black/30 text-transparent group-hover:text-white"
        }`}
      >
        {isSelected && (
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
            <path d="M10 3L5 8.5 2 5.5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
    </div>
  );
}
