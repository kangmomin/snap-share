"use client";

import { useEffect, type RefObject } from "react";

interface UseModalA11yOptions {
  /** 다이얼로그 컨테이너 ref — tabIndex={-1} 로 두고 마운트 시 포커스 받음 */
  ref: RefObject<HTMLElement | null>;
  /** ESC 또는 트랩 동작 시 호출되는 닫기 콜백 (호출부에서 cleanup 책임) */
  onClose: () => void;
  /** 모달 닫힘 시 포커스를 복귀시킬 트리거 요소 (선택) */
  triggerRef?: RefObject<HTMLElement | null>;
}

/**
 * 모달 a11y 패턴을 단일 hook 으로 묶음:
 *   1) 마운트 시 다이얼로그 컨테이너로 포커스 이동
 *   2) ESC 키 → onClose 호출
 *   3) Tab/Shift+Tab — 다이얼로그 내부에서만 포커스 순환 (focus trap)
 *   4) 언마운트 시 triggerRef 가 있으면 그쪽으로 포커스 복귀
 *
 * onClose 는 useEffect 의존성에 들어가므로 호출부에서 안정적이지 않으면
 * useCallback 으로 감싸 전달할 것.
 */
export function useModalA11y({
  ref,
  onClose,
  triggerRef,
}: UseModalA11yOptions) {
  // 1) 마운트 시 포커스 이동, 4) 언마운트 시 트리거로 복귀
  useEffect(() => {
    const previousTrigger = triggerRef?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    ref.current?.focus();
    return () => {
      if (previousTrigger?.isConnected) previousTrigger.focus();
    };
    // ref / triggerRef 객체 자체는 안정적이라 의존성에서 ref.current 읽기 시점만 중요
  }, [ref, triggerRef]);

  // 2) ESC 닫기 + 3) Tab/Shift+Tab 포커스 트랩
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;

      const dialog = ref.current;
      if (!dialog) return;

      // 다이얼로그 내부에서 포커스 가능한 요소만 추출 (disabled, tabindex=-1 제외)
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => !el.hasAttribute("disabled"));

      if (focusables.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        // Shift+Tab: 첫 요소(또는 컨테이너) → 마지막 요소로 순환
        if (active === first || active === dialog || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        // Tab: 마지막 요소 → 첫 요소로 순환
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [ref, onClose]);
}
