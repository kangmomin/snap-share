"use client";

import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";
import type { DriveImage } from "@/lib/drive";
import type { GuestSelection } from "./GalleryView";

interface ReelsViewProps {
  images: DriveImage[];
  initialIndex: number;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onLoadMore: () => void;
  hasNextPage: boolean | undefined;
  isFetchingNextPage: boolean;
  /** ESC 또는 X 버튼으로 그리드 모드로 복귀 */
  onExitReels?: () => void;
  /** 셀렉 모드 — 다운로드용 selection 대신 ♡/별점 UI 사용 */
  selectMode?: boolean;
  /** 셀렉 모드에서 이미지별 게스트 평가 상태 */
  guestSelections?: Map<string, GuestSelection>;
  /** 셀렉 모드에서 평가 갱신 — 낙관적 업데이트 후 서버 POST */
  onUpdateSelection?: (image: DriveImage, patch: Partial<GuestSelection>) => void;
}

export function ReelsView({
  images,
  initialIndex,
  selected,
  onToggleSelect,
  onLoadMore,
  hasNextPage,
  isFetchingNextPage,
  onExitReels,
  selectMode = false,
  guestSelections,
  onUpdateSelection,
}: ReelsViewProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [direction, setDirection] = useState(0);
  const touchStartY = useRef<number | null>(null);

  const currentImage = images[currentIndex];

  // 마지막에서 2개 전에 다음 페이지 미리 로드 (중복 요청 방지를 위해 isFetchingNextPage 확인)
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && currentIndex >= images.length - 2) {
      onLoadMore();
    }
  }, [currentIndex, images.length, hasNextPage, isFetchingNextPage, onLoadMore]);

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
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (currentIndex < images.length - 1) {
          setDirection(1);
          setCurrentIndex((i) => i + 1);
        } else if (hasNextPage && !isFetchingNextPage) {
          // 끝에서 더 있으면 다음 페이지 요청 (도착하면 useEffect 가 prefetch 처리)
          onLoadMore();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (currentIndex > 0) {
          setDirection(-1);
          setCurrentIndex((i) => i - 1);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        onExitReels?.();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    currentIndex,
    images.length,
    hasNextPage,
    isFetchingNextPage,
    onLoadMore,
    onExitReels,
  ]);

  function goToNext() {
    if (currentIndex < images.length - 1) {
      setDirection(1);
      setCurrentIndex((i) => i + 1);
    }
  }

  function goToPrev() {
    if (currentIndex > 0) {
      setDirection(-1);
      setCurrentIndex((i) => i - 1);
    }
  }

  function handleTouchStart(e: React.TouchEvent) {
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

  return (
    <div
      className="relative flex flex-1 flex-col overflow-hidden bg-black"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* 상단 바: 카운터 + 닫기 버튼 (그라디언트 배경으로 가독성 확보) */}
      <div className="absolute top-0 inset-x-0 z-10 flex items-center justify-between p-4 bg-gradient-to-b from-black/60 to-transparent text-white">
        <span className="text-sm font-medium" aria-live="polite">
          {currentIndex + 1} / {images.length}
        </span>
        {onExitReels && (
          <button
            onClick={onExitReels}
            aria-label="릴스 닫기"
            className="rounded-full p-1 hover:bg-white/10 transition-colors"
          >
            <X size={24} aria-hidden="true" />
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
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: 0.3, ease: "easeInOut" }}
          className="absolute inset-0 flex items-center justify-center"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={currentImage.fullUrl}
            alt={currentImage.name}
            className="max-h-full max-w-full object-contain"
          />
        </motion.div>
      </AnimatePresence>

      {/* 하단 UI — 셀렉 모드: ♡ 토글 + 별점 1-5 / 일반 모드: 다운로드용 ♡ 토글 */}
      {selectMode ? (
        <div className="absolute bottom-4 left-0 right-0 flex items-center justify-between gap-4 px-4">
          {/* 별점 1~5 */}
          <div className="flex items-center gap-1" role="radiogroup" aria-label={`${currentImage.name} 별점`}>
            {([1, 2, 3, 4, 5] as const).map((star) => {
              const filled = guestRating !== null && star <= guestRating;
              return (
                <button
                  key={star}
                  type="button"
                  role="radio"
                  aria-checked={guestRating === star}
                  aria-label={`${star}점`}
                  onClick={() => handleRatingClick(star)}
                  className="transition-transform active:scale-90"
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
            aria-pressed={guestLiked}
            aria-label={`${currentImage.name} ${guestLiked ? "좋아요 해제" : "좋아요"}`}
            className="transition-transform active:scale-90"
          >
            <HeartIcon isFilled={guestLiked} />
          </button>
        </div>
      ) : (
        <div className="absolute bottom-4 left-0 right-0 flex items-center justify-end px-4">
          <button
            onClick={() => onToggleSelect(currentImage.id)}
            aria-pressed={isSelected}
            aria-label={`${currentImage.name} ${isSelected ? "선택 해제" : "선택"}`}
            className="transition-transform active:scale-90"
          >
            <HeartIcon isFilled={isSelected} />
          </button>
        </div>
      )}

      {/* 키보드 네비게이션 (데스크톱) */}
      {currentIndex > 0 && (
        <button
          onClick={goToPrev}
          className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-2 text-white hover:bg-black/60"
          aria-label="이전 이미지"
        >
          ▲
        </button>
      )}
      {currentIndex < images.length - 1 && (
        <button
          onClick={goToNext}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-2 text-white hover:bg-black/60"
          aria-label="다음 이미지"
        >
          ▼
        </button>
      )}
    </div>
  );
}

interface HeartIconProps {
  isFilled: boolean;
}

function HeartIcon({ isFilled }: HeartIconProps) {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill={isFilled ? "#ef4444" : "none"}
      stroke={isFilled ? "#ef4444" : "white"}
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
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill={isFilled ? "#facc15" : "none"}
      stroke={isFilled ? "#facc15" : "white"}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}
