"use client";

import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";
import type { DriveImage } from "@/lib/drive";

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

      {/* 하단 UI: 하트(선택) 토글만 (카운터는 상단으로 이동) */}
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
