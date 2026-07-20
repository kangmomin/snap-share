"use client";

import { useRef, useState, useCallback, useEffect } from "react";
import type { DriveImage } from "@/types/drive";
import type { GuestSelection } from "./GalleryView";

interface GridViewProps {
  images: DriveImage[];
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  /** 박스 안 항목들을 기존 selected 에 '추가' (Shift 드래그) */
  onBulkSelect?: (ids: string[]) => void;
  /** 박스 안 항목들로 selected 를 '대체' (일반 드래그) */
  onReplaceSelect?: (ids: string[]) => void;
  onLoadMore: () => void;
  hasNextPage: boolean | undefined;
  isFetchingNextPage: boolean;
  onOpenReels: (index: number) => void;
  /** true: 셀렉 모드(게스트). 체크박스/드래그 대신 ♡/별점 뱃지 표시. */
  selectMode?: boolean;
  /** 셀렉 모드에서 이미지별 게스트 평가 상태 (id 기준) */
  guestSelections?: Map<string, GuestSelection>;
}

interface DragRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 두 사각형이 교차하는지 확인 */
function rectsIntersect(a: DOMRect, b: DragRect): boolean {
  return !(
    a.right < b.x ||
    a.left > b.x + b.width ||
    a.bottom < b.y ||
    a.top > b.y + b.height
  );
}

export function GridView({
  images,
  selected,
  onToggleSelect,
  onBulkSelect,
  onReplaceSelect,
  onLoadMore,
  hasNextPage,
  isFetchingNextPage,
  onOpenReels,
  selectMode = false,
  guestSelections,
}: GridViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  // pointerDown 시점의 Shift 키 상태를 보존 (move/up 시점이 아닌 down 시점이 기준)
  const dragShift = useRef(false);
  const [dragRect, setDragRect] = useState<DragRect | null>(null);
  const isDragging = useRef(false);

  // 무한 스크롤: sentinel 이 스크롤 컨테이너 안에서 보이면 다음 페이지 fetch.
  // rootMargin 200px 로 사용자가 끝에 닿기 전 미리 로드해 끊김을 줄인다.
  // onLoadMore 는 매 렌더마다 새 함수일 수 있으므로 ref 로 latest 값을 추적해
  // observer 를 매번 재생성하지 않는다.
  const onLoadMoreRef = useRef(onLoadMore);
  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  }, [onLoadMore]);

  useEffect(() => {
    if (!hasNextPage || isFetchingNextPage) return;
    const sentinel = sentinelRef.current;
    const root = containerRef.current;
    if (!sentinel || !root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onLoadMoreRef.current();
        }
      },
      { root, rootMargin: "200px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // 셀렉 모드는 다운로드용 selection 이 없어 드래그 선택 자체를 비활성
    if (selectMode) return;
    // 체크박스 버튼 클릭은 드래그 시작 제외
    if ((e.target as HTMLElement).closest("button")) return;
    // 스크롤 컨테이너 내부의 img 클릭도 제외 (릴스 열기 용)
    if ((e.target as HTMLElement).tagName === "IMG") return;

    const container = containerRef.current;
    if (!container) return;

    const containerRect = container.getBoundingClientRect();
    dragStart.current = {
      x: e.clientX - containerRect.left + container.scrollLeft,
      y: e.clientY - containerRect.top + container.scrollTop,
    };
    dragShift.current = e.shiftKey;
    isDragging.current = false;
    container.setPointerCapture(e.pointerId);
  }, [selectMode]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    const container = containerRef.current;
    if (!container) return;

    const containerRect = container.getBoundingClientRect();
    const currentX = e.clientX - containerRect.left + container.scrollLeft;
    const currentY = e.clientY - containerRect.top + container.scrollTop;

    const dx = Math.abs(currentX - dragStart.current.x);
    const dy = Math.abs(currentY - dragStart.current.y);

    // 5px 이상 움직여야 드래그로 인식
    if (!isDragging.current && (dx > 5 || dy > 5)) {
      isDragging.current = true;
    }

    if (!isDragging.current) return;

    const x = Math.min(currentX, dragStart.current.x);
    const y = Math.min(currentY, dragStart.current.y);
    const width = Math.abs(currentX - dragStart.current.x);
    const height = Math.abs(currentY - dragStart.current.y);

    setDragRect({ x, y, width, height });
  }, []);

  const handlePointerUp = useCallback(() => {
    if (isDragging.current && dragRect) {
      const container = containerRef.current;
      if (container) {
        const containerRect = container.getBoundingClientRect();
        // dragRect 는 scroll-relative 좌표 → 뷰포트 좌표로 변환
        const viewportRect: DragRect = {
          x: dragRect.x + containerRect.left - container.scrollLeft,
          y: dragRect.y + containerRect.top - container.scrollTop,
          width: dragRect.width,
          height: dragRect.height,
        };

        const intersectedIds: string[] = [];
        itemRefs.current.forEach((el, id) => {
          const elRect = el.getBoundingClientRect();
          if (rectsIntersect(elRect, viewportRect)) {
            intersectedIds.push(id);
          }
        });

        // pointerDown 시점의 Shift 키를 기준으로 추가 vs 대체 분기.
        // - Shift 드래그: 기존 selected 에 '추가' (다중 영역 선택 가능)
        // - 일반 드래그: 박스 안 항목들로 selected 를 '대체' (빈 영역 드래그 시 선택 해제)
        if (dragShift.current) {
          if (intersectedIds.length > 0 && onBulkSelect) {
            onBulkSelect(intersectedIds);
          }
        } else if (onReplaceSelect) {
          // 빈 영역 드래그도 명시적으로 [] 를 전달해 기존 선택을 비운다
          onReplaceSelect(intersectedIds);
        } else if (intersectedIds.length > 0 && onBulkSelect) {
          // onReplaceSelect 미제공 시 폴백
          onBulkSelect(intersectedIds);
        }
      }
    }

    dragStart.current = null;
    dragShift.current = false;
    isDragging.current = false;
    setDragRect(null);
  }, [dragRect, onBulkSelect, onReplaceSelect]);

  // ESC 키로 드래그 취소
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && isDragging.current) {
        dragStart.current = null;
        isDragging.current = false;
        setDragRect(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative grid grid-cols-2 gap-1 overflow-auto p-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 select-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {images.map((img, index) => (
        <GridItem
          key={img.id}
          image={img}
          index={index}
          isSelected={selected.has(img.id)}
          onToggleSelect={() => onToggleSelect(img.id)}
          onOpenReels={() => onOpenReels(index)}
          itemRef={(el) => {
            if (el) itemRefs.current.set(img.id, el);
            else itemRefs.current.delete(img.id);
          }}
          selectMode={selectMode}
          selection={guestSelections?.get(img.id)}
        />
      ))}

      {hasNextPage && (
        <div
          ref={sentinelRef}
          className="col-span-full flex justify-center py-3 text-sm text-zinc-500"
          aria-live="polite"
        >
          {isFetchingNextPage ? "불러오는 중..." : ""}
        </div>
      )}

      {/* 드래그 선택 박스 오버레이 (dragRect 가 set 되는 시점이 곧 isDragging=true) */}
      {dragRect && (
        <div
          className="pointer-events-none absolute border-2 border-blue-500 bg-blue-500/10"
          style={{
            left: dragRect.x,
            top: dragRect.y,
            width: dragRect.width,
            height: dragRect.height,
          }}
        />
      )}
    </div>
  );
}

interface GridItemProps {
  image: DriveImage;
  index: number;
  isSelected: boolean;
  onToggleSelect: () => void;
  onOpenReels: () => void;
  itemRef: (el: HTMLDivElement | null) => void;
  selectMode?: boolean;
  selection?: GuestSelection;
}

function GridItem({
  image,
  isSelected,
  onToggleSelect,
  onOpenReels,
  itemRef,
  selectMode = false,
  selection,
}: GridItemProps) {
  return (
    <div
      ref={itemRef}
      className="group relative aspect-square overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800"
    >
      {/* 이미지 자체를 버튼으로 감싸 키보드 접근성 확보 (Enter/Space 로 릴스 열림) */}
      <button
        type="button"
        onClick={onOpenReels}
        aria-label={`${image.name} 크게 보기`}
        className="block h-full w-full"
      >
        {/* a11y: 부모 button 의 aria-label 이 이미지 이름을 제공하므로 img alt 는 빈 문자열로 두어 SR 중복 발화를 방지 */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image.thumbnailUrl}
          alt=""
          className="h-full w-full object-cover transition-transform group-hover:scale-105 cursor-pointer"
          loading="lazy"
          draggable={false}
        />
      </button>

      {selectMode ? (
        // 셀렉 모드: 좋아요/별점 뱃지 (읽기 전용 — 편집은 릴스에서)
        <SelectionBadges selection={selection} fileName={image.name} />
      ) : (
        // 일반 모드: 다운로드용 선택 체크박스
        <button
          type="button"
          role="checkbox"
          aria-checked={isSelected}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect();
          }}
          aria-label={`${image.name} 선택`}
          className={`absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 transition-all ${
            isSelected
              ? "border-blue-500 bg-blue-500 text-white"
              : "border-white bg-black/30 text-transparent group-hover:text-white"
          }`}
        >
          {isSelected && (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <path
                d="M10 3L5 8.5 2 5.5"
                stroke="currentColor"
                strokeWidth="2"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}

interface SelectionBadgesProps {
  selection: GuestSelection | undefined;
  fileName: string;
}

/**
 * 셀렉 모드 그리드 뱃지 — 좋아요(♡) 와 별점(★N) 을 좌상/우상 코너에 표시.
 * 클릭은 부모 버튼(이미지) 으로 propagate 되어 릴스가 열린다.
 */
function SelectionBadges({ selection, fileName }: SelectionBadgesProps) {
  const liked = selection?.liked ?? false;
  const rating = selection?.rating ?? null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-1.5">
      {/* 좋아요 */}
      <span
        className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold shadow ${
          liked ? "bg-red-500 text-white" : "bg-black/40 text-white/60"
        }`}
        aria-label={liked ? `${fileName} 좋아요` : `${fileName} 좋아요 미부여`}
      >
        ♡
      </span>
      {/* 별점 */}
      {rating !== null ? (
        <span
          className="flex h-6 min-w-6 items-center justify-center rounded-full bg-yellow-400 px-1.5 text-xs font-semibold text-black shadow"
          aria-label={`${fileName} 별점 ${rating}점`}
        >
          ★{rating}
        </span>
      ) : (
        <span
          className="flex h-6 min-w-6 items-center justify-center rounded-full bg-black/40 px-1.5 text-xs font-semibold text-white/60 shadow"
          aria-label={`${fileName} 별점 미부여`}
        >
          ★
        </span>
      )}
    </div>
  );
}
