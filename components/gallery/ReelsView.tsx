"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { SelectionCheckbox } from "./SelectionCheckbox";
import { MediaDetail } from "./MediaDetail";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import type { DriveImage } from "@/types/drive";
import type { GuestSelection } from "./GalleryView";

interface ReelsViewProps {
  images: DriveImage[];
  currentFileId?: string;
  onCurrentFileChange: (id: string) => void;
  onRefreshImages?: () => Promise<unknown>;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onLoadMore: () => void;
  hasNextPage: boolean | undefined;
  isFetchingNextPage: boolean;
  /** ESC 또는 X 버튼으로 그리드 모드로 복귀 */
  onExitReels?: () => void;
  /** 체크 상태와 독립적인 하트·별점 평가 권한 */
  canSelect?: boolean;
  markForDownload?: boolean;
  readOnly?: boolean;
  allowOriginal?: boolean;
  rawEndpointBase?: string;
  /** 셀렉 권한이 있을 때 이미지별 게스트 평가 상태 */
  guestSelections?: Map<string, GuestSelection>;
  /** 셀렉 권한이 있을 때 평가 갱신 — 낙관적 업데이트 후 서버 POST */
  onUpdateSelection?: (
    image: DriveImage,
    patch: Partial<GuestSelection>,
  ) => void;
}

export function ReelsView({
  images,
  currentFileId,
  onCurrentFileChange,
  onRefreshImages,
  selected,
  onToggleSelect,
  onLoadMore,
  hasNextPage,
  isFetchingNextPage,
  onExitReels,
  canSelect = false,
  markForDownload,
  guestSelections,
  onUpdateSelection,
  readOnly,
  allowOriginal,
  rawEndpointBase,
}: ReelsViewProps) {
  const reducedMotion = useReducedMotion();
  const currentIndex = Math.max(
    0,
    images.findIndex((image) => image.id === currentFileId),
  );
  const [direction, setDirection] = useState(0);
  const touchStartY = useRef<number | null>(null);

  // images 가 줄어들면(리페치/무효화) currentIndex 가 범위를 벗어날 수 있으므로 렌더
  // 중에 클램프한다 — effect 로 setState 하면 캐스케이딩 렌더를 유발해 지양한다.
  const safeIndex =
    images.length > 0
      ? Math.min(currentIndex, images.length - 1)
      : currentIndex;
  const currentImage = images[safeIndex];
  // 마지막에서 2개 전에 다음 페이지 미리 로드 (중복 요청 방지를 위해 isFetchingNextPage 확인)
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && safeIndex >= images.length - 2) {
      onLoadMore();
    }
  }, [safeIndex, images.length, hasNextPage, isFetchingNextPage, onLoadMore]);

  // 인접 이미지 프리로드 — 다음 2장 + 이전 1장을 백그라운드에서 캐시 워밍.
  // new Image() 가 디코딩까지 트리거하므로 실제 swipe 시 즉시 표시된다.
  useEffect(() => {
    const offsets = [1, 2, -1];
    const preloaders: HTMLImageElement[] = [];
    for (const off of offsets) {
      const target = images[currentIndex + off];
      if (!target?.fullUrl) continue;
      const img = new Image();
      img.src = target.fullUrl;
      preloaders.push(img);
    }
    return () => {
      // 핸들러만 정리 — img.src="" 는 일부 브라우저(모바일 Safari)에서 문서 base URL 로
      // GET 을 유발하므로 쓰지 않는다. in-flight 로드는 GC 에 맡긴다.
      for (const img of preloaders) {
        img.onload = null;
        img.onerror = null;
      }
    };
  }, [currentIndex, images]);

  // 전체 화면 뷰어가 떠 있는 동안 뒤쪽 문서가 스와이프에 끌려 스크롤되지 않도록 잠근다.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previous;
    };
  }, []);

  // 키보드 네비게이션 (a11y): ↓ 다음, ↑ 이전, ESC 그리드 복귀
  // 끝 인덱스에서 ↓ 입력 시 hasNextPage 가 있으면 추가 fetch 트리거.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // input/textarea 등 포커스 시에는 무시
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          (e.key !== "Escape" &&
            target.closest(
              '[role="radiogroup"], [data-viewer-controls], video, iframe',
            )) ||
          target.tagName === "SELECT")
      ) {
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (safeIndex < images.length - 1) {
          setDirection(1);
          onCurrentFileChange(images[safeIndex + 1].id);
        } else if (hasNextPage && !isFetchingNextPage) {
          // 끝에서 더 있으면 다음 페이지 요청 (도착하면 useEffect 가 prefetch 처리)
          onLoadMore();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (safeIndex > 0) {
          setDirection(-1);
          onCurrentFileChange(images[safeIndex - 1].id);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        onExitReels?.();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    safeIndex,
    images,
    onCurrentFileChange,
    hasNextPage,
    isFetchingNextPage,
    onLoadMore,
    onExitReels,
  ]);

  function goToNext() {
    if (safeIndex < images.length - 1) {
      setDirection(1);
      onCurrentFileChange(images[safeIndex + 1].id);
    }
  }

  function goToPrev() {
    if (safeIndex > 0) {
      setDirection(-1);
      onCurrentFileChange(images[safeIndex - 1].id);
    }
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (
      (e.target as HTMLElement).closest(
        "button, input, select, video, iframe, [data-viewer-controls]",
      )
    )
      return;
    const viewer = (e.target as HTMLElement).closest("[data-media-viewer]");
    if (viewer && viewer.getAttribute("data-zoom") !== "1") return;
    if (e.touches.length !== 1) {
      touchStartY.current = null;
      return;
    }
    touchStartY.current = e.touches[0].clientY;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartY.current === null) return;
    const diff = touchStartY.current - e.changedTouches[0].clientY;
    // 위로 스와이프 → 다음
    if (diff > 50) goToNext();
    // 아래로 스와이프 → 이전
    else if (diff < -50) goToPrev();
    touchStartY.current = null;
  }

  if (!currentImage) return null;

  const isSelected = selected.has(currentImage.id);
  const guestSelection = guestSelections?.get(currentImage.id);
  const guestLiked = guestSelection?.liked ?? false;
  const guestRating = guestSelection?.rating ?? null;

  // 별점 클릭: 같은 별 다시 누르면 해제(null), 다른 별이면 그 별로 변경.
  function handleRatingClick(star: 1 | 2 | 3 | 4 | 5) {
    if (!onUpdateSelection) return;
    const next = guestRating === star ? null : star;
    onUpdateSelection(currentImage, { rating: next });
  }

  function handleSelectLike() {
    if (!onUpdateSelection) return;
    onUpdateSelection(currentImage, { liked: !guestLiked });
  }

  const isImage = currentImage.mimeType.startsWith("image/");

  // 모바일에서도 화면을 가득 쓰도록 문서 최상단에 100dvh 전체 화면 레이어로 띄운다.
  return createPortal(
    <div
      className="fixed inset-x-0 top-0 z-40 flex h-dvh flex-col overflow-hidden overscroll-contain bg-zinc-950"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => {
        touchStartY.current = null;
      }}
    >
      {/* 상단 바: 카운터 + 닫기 버튼 (그라디언트 배경으로 가독성 확보) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-linear-to-b from-black/60 to-transparent px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-6 text-white sm:px-4 [&>*]:pointer-events-auto">
        <span
          className="rounded-full bg-white/10 px-3 py-1 text-sm font-medium tabular-nums ring-1 ring-white/15 backdrop-blur-md"
          aria-live="polite"
        >
          {safeIndex + 1} / {images.length}
        </span>
        {onExitReels && (
          <button
            onClick={onExitReels}
            aria-label="릴스 닫기"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-white/20"
          >
            <X size={22} aria-hidden="true" />
          </button>
        )}
      </div>

      <AnimatePresence initial={false} custom={direction} mode="popLayout">
        <motion.div
          key={currentImage.id}
          custom={direction}
          variants={{
            enter: (d: number) => ({ y: d > 0 ? "100%" : "-100%", opacity: 0 }),
            center: { y: "0%", opacity: 1 },
            exit: (d: number) => ({ y: d > 0 ? "-100%" : "100%", opacity: 0 }),
          }}
          initial={reducedMotion ? false : "enter"}
          animate="center"
          exit="exit"
          transition={{ duration: reducedMotion ? 0 : 0.3, ease: "easeInOut" }}
          className={`absolute inset-0 flex items-center justify-center [--viewer-controls-bottom:calc(max(0.75rem,env(safe-area-inset-bottom))+4rem)] ${isImage ? "" : "pt-[calc(max(0.5rem,env(safe-area-inset-top))+3.5rem)] pb-[calc(max(0.75rem,env(safe-area-inset-bottom))+3.75rem)] sm:px-16"}`}
        >
          <MediaDetail
            key={currentImage.id}
            image={currentImage}
            allowOriginal={allowOriginal}
            rawEndpointBase={rawEndpointBase}
            onRefresh={onRefreshImages}
          />
        </motion.div>
      </AnimatePresence>

      <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-10 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-1 rounded-full bg-black/50 px-1 text-white shadow-lg ring-1 ring-white/15 backdrop-blur-md">
        <SelectionCheckbox
          name={currentImage.name}
          checked={isSelected}
          forDownload={markForDownload}
          onToggle={() => onToggleSelect(currentImage.id)}
        />
        {canSelect && (
          <div className="flex flex-wrap items-center justify-center border-l border-white/15 pl-1">
            {/* 별점 1~5 */}
            <div
              className="flex items-center"
              role="radiogroup"
              aria-label={`${currentImage.name} 별점`}
              onKeyDown={(e) => {
                if (
                  ![
                    "ArrowDown",
                    "ArrowUp",
                    "ArrowLeft",
                    "ArrowRight",
                    "Home",
                    "End",
                  ].includes(e.key)
                )
                  return;
                e.preventDefault();
                e.stopPropagation();
                const buttons = Array.from(
                  e.currentTarget.querySelectorAll<HTMLButtonElement>(
                    '[role="radio"]',
                  ),
                );
                const index = buttons.indexOf(e.target as HTMLButtonElement);
                const next =
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? 4
                      : (index +
                          (["ArrowRight", "ArrowDown"].includes(e.key)
                            ? 1
                            : 4)) %
                        5;
                buttons[next]?.focus();
                onUpdateSelection?.(currentImage, { rating: next + 1 });
              }}
            >
              {([1, 2, 3, 4, 5] as const).map((star) => {
                const filled = guestRating !== null && star <= guestRating;
                return (
                  <button
                    key={star}
                    type="button"
                    role="radio"
                    disabled={readOnly}
                    aria-checked={guestRating === star}
                    tabIndex={star === (guestRating ?? 1) ? 0 : -1}
                    aria-label={`${star}점`}
                    onClick={() => handleRatingClick(star)}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-full transition-[background-color,transform] hover:bg-white/10 motion-safe:active:scale-90 disabled:opacity-50 disabled:hover:bg-transparent"
                  >
                    <StarIcon isFilled={filled} />
                  </button>
                );
              })}
            </div>
            {/* 좋아요 */}
            <button
              type="button"
              onClick={handleSelectLike}
              disabled={readOnly}
              aria-pressed={guestLiked}
              aria-label={`${currentImage.name} ${guestLiked ? "좋아요 해제" : "좋아요"}`}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full transition-[background-color,transform] hover:bg-white/10 motion-safe:active:scale-90 disabled:opacity-50 disabled:hover:bg-transparent"
            >
              <HeartIcon isFilled={guestLiked} />
            </button>
          </div>
        )}
      </div>

      {/* 키보드 네비게이션 (데스크톱) */}
      {safeIndex > 0 && (
        <button
          onClick={goToPrev}
          className="absolute left-2 top-1/2 z-10 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-white/20 sm:left-4"
          aria-label="이전 이미지"
        >
          <ChevronUp size={22} aria-hidden="true" />
        </button>
      )}
      {safeIndex < images.length - 1 && (
        <button
          onClick={goToNext}
          className="absolute right-2 top-1/2 z-10 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-white/20 sm:right-4"
          aria-label="다음 이미지"
        >
          <ChevronDown size={22} aria-hidden="true" />
        </button>
      )}
    </div>,
    document.body,
  );
}

interface HeartIconProps {
  isFilled: boolean;
}

function HeartIcon({ isFilled }: HeartIconProps) {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill={isFilled ? "#f43f5e" : "none"}
      stroke={isFilled ? "#f43f5e" : "rgb(255 255 255 / 0.85)"}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}

interface StarIconProps {
  isFilled: boolean;
}

function StarIcon({ isFilled }: StarIconProps) {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill={isFilled ? "#fbbf24" : "none"}
      stroke={isFilled ? "#fbbf24" : "rgb(255 255 255 / 0.85)"}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}
