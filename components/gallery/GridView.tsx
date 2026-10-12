"use client";

import {
  useRef,
  useState,
  useCallback,
  useEffect,
  memo,
  Fragment,
} from "react";
import { Heart } from "lucide-react";
import { captureDay } from "@/lib/media";
import { SelectionCheckbox } from "./SelectionCheckbox";
import { ImagePreview } from "./ImagePreview";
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
  /** 셀렉 권한이 있으면 체크와 독립적인 하트·별점 평가를 표시한다. */
  canSelect?: boolean;
  markForDownload?: boolean;
  /** 셀렉 권한이 있을 때 이미지별 게스트 평가 상태 (id 기준) */
  guestSelections?: Map<string, GuestSelection>;
  onUpdateSelection?: (
    image: DriveImage,
    patch: Partial<GuestSelection>,
  ) => void;
  readOnly?: boolean;
  groupByDate?: boolean;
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
  canSelect = false,
  markForDownload,
  guestSelections,
  onUpdateSelection,
  readOnly,
  groupByDate,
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
      { root: null, rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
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
    },
    [],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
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
    },
    [],
  );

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

  const registerItem = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) itemRefs.current.set(id, el);
    else itemRefs.current.delete(id);
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative grid auto-rows-max content-start grid-cols-2 gap-2 overflow-auto p-3 sm:grid-cols-3 sm:gap-3 sm:p-4 md:grid-cols-4 lg:grid-cols-5 select-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragStart.current = null;
        dragShift.current = false;
        isDragging.current = false;
        setDragRect(null);
      }}
      onLostPointerCapture={() => {
        dragStart.current = null;
        isDragging.current = false;
        setDragRect(null);
      }}
    >
      {images.map((img, index) => (
        <Fragment key={img.id}>
          {groupByDate &&
            (index === 0 ||
              captureDay(img) !== captureDay(images[index - 1])) && (
              <h3 className="col-span-full px-1 pt-4 pb-1 text-sm font-semibold tracking-tight text-zinc-800 first:pt-1 dark:text-zinc-200">
                {captureDay(img)}
              </h3>
            )}
          <GridItem
            key={img.id}
            image={img}
            index={index}
            isSelected={selected.has(img.id)}
            onToggleSelect={onToggleSelect}
            onOpenReels={onOpenReels}
            registerItem={registerItem}
            canSelect={canSelect}
            markForDownload={markForDownload}
            selection={guestSelections?.get(img.id)}
            onUpdateSelection={onUpdateSelection}
            readOnly={readOnly}
          />
        </Fragment>
      ))}

      {hasNextPage && (
        <div
          ref={sentinelRef}
          className="col-span-full flex justify-center py-4 text-sm text-zinc-500 dark:text-zinc-400"
          aria-live="polite"
        >
          {isFetchingNextPage ? "불러오는 중..." : ""}
        </div>
      )}

      {/* 드래그 선택 박스 오버레이 (dragRect 가 set 되는 시점이 곧 isDragging=true) */}
      {dragRect && (
        <div
          className="pointer-events-none absolute rounded-md border-2 border-brand-500 bg-brand-500/10"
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
  onToggleSelect: (id: string) => void;
  onOpenReels: (index: number) => void;
  registerItem: (id: string, el: HTMLDivElement | null) => void;
  canSelect?: boolean;
  markForDownload?: boolean;
  selection?: GuestSelection;
  onUpdateSelection?: (
    image: DriveImage,
    patch: Partial<GuestSelection>,
  ) => void;
  readOnly?: boolean;
}

const GridItem = memo(function GridItem({
  image,
  index,
  isSelected,
  onToggleSelect,
  onOpenReels,
  registerItem,
  canSelect = false,
  markForDownload,
  selection,
  onUpdateSelection,
  readOnly,
}: GridItemProps) {
  const itemRef = useCallback(
    (el: HTMLDivElement | null) => registerItem(image.id, el),
    [image.id, registerItem],
  );
  return (
    <div
      ref={itemRef}
      className={`group relative aspect-square overflow-hidden rounded-xl bg-zinc-100 shadow-xs ring-offset-2 ring-offset-background transition-[box-shadow] duration-200 dark:bg-zinc-800 ${isSelected ? "ring-2 ring-brand-500 dark:ring-brand-400" : "hover:shadow-lift hover:ring-2 hover:ring-brand-300/70 dark:hover:ring-brand-700/70"}`}
    >
      {/* 이미지 자체를 버튼으로 감싸 키보드 접근성 확보 (Enter/Space 로 릴스 열림) */}
      <button
        type="button"
        onClick={() => onOpenReels(index)}
        data-file-id={image.id}
        aria-label={`${image.name} 크게 보기`}
        className="block h-full w-full -outline-offset-4"
      >
        <ImagePreview
          key={image.thumbnailUrl + image.fullUrl}
          src={image.thumbnailUrl}
          fallbackSrc={image.fullUrl}
          alt=""
          lazy
          className={`h-full w-full cursor-pointer object-cover transition-[transform,filter] duration-300 ease-out motion-safe:group-hover:scale-[1.04] ${isSelected ? "brightness-90" : ""}`}
        />
      </button>

      <SelectionCheckbox
        name={image.name}
        checked={isSelected}
        forDownload={markForDownload}
        onToggle={() => onToggleSelect(image.id)}
        className="absolute left-0.5 top-0.5"
      />
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 via-black/35 to-transparent px-2.5 pt-6 pb-1.5 text-xs font-medium text-white ${canSelect ? "pr-24" : ""}`}
      >
        <span className="block truncate">{image.name}</span>
      </div>
      {canSelect && (
        <fieldset disabled={readOnly} className="contents">
          <button
            type="button"
            aria-label={`${image.name} ${selection?.liked ? "좋아요 해제" : "좋아요"}`}
            aria-pressed={selection?.liked ?? false}
            onClick={() =>
              onUpdateSelection?.(image, { liked: !selection?.liked })
            }
            className="absolute top-0.5 right-0.5 flex min-h-11 min-w-11 items-center justify-center rounded-full bg-black/40 px-2 text-white backdrop-blur-sm transition-[background-color,transform] -outline-offset-2 hover:bg-black/60 disabled:opacity-60 motion-safe:active:scale-90"
          >
            <Heart
              aria-hidden="true"
              className={`size-5 ${selection?.liked ? "fill-rose-500 text-rose-500" : ""}`}
            />
          </button>
          <select
            aria-label={`${image.name} 별점 선택`}
            value={selection?.rating ?? ""}
            onChange={(e) =>
              onUpdateSelection?.(image, {
                rating: e.target.value ? Number(e.target.value) : null,
              })
            }
            className={`absolute right-1 bottom-1 min-h-11 max-w-[calc(100%-0.5rem)] rounded-full bg-black/45 px-2 text-xs backdrop-blur-sm transition-colors -outline-offset-2 hover:bg-black/60 disabled:opacity-60 [&_option]:bg-zinc-900 [&_option]:text-white ${selection?.rating ? "font-semibold text-amber-300" : "text-white"}`}
          >
            <option value="">별점 없음</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                ★ {n}
              </option>
            ))}
          </select>
        </fieldset>
      )}
    </div>
  );
});
