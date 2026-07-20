"use client";

import { useCallback, useRef, useState } from "react";
import { loginUrl } from "@/lib/api/use-me";
import { useModalA11y } from "@/lib/use-modal-a11y";

const DISMISSED_KEY = "snapshare_login_dismissed";

function isDismissed(): boolean {
  if (typeof window === "undefined") return false;
  return !!localStorage.getItem(DISMISSED_KEY);
}

export function LoginRecommendModal() {
  // lazy initializer 로 초기 상태 결정 — useEffect + setState 패턴 사용 시
  // SSR 은 false, hydration 은 실제 값으로 다르게 계산되어 React 19 hydration 경고가 발생.
  // lazy initializer 는 클라이언트에서만 실행되므로 이 컴포넌트가 "use client"로 선언된 경우 안전.
  const [isVisible, setIsVisible] = useState(() => !isDismissed());
  const [dontShowAgain, setDontShowAgain] = useState(false);

  const handleDismiss = useCallback(() => {
    if (dontShowAgain) {
      localStorage.setItem(DISMISSED_KEY, "1");
    }
    setIsVisible(false);
  }, [dontShowAgain]);

  const handleLogin = useCallback(() => {
    window.location.href = loginUrl(
      window.location.pathname + window.location.search
    );
  }, []);

  // hook 일관성: isVisible=false 일 때 자식이 mount 되지 않아 useModalA11y 가
  // 호출되지 않도록 부모에서 분기. focus trap/ESC 리스너는 모달이 보일 때만 활성화.
  if (!isVisible) return null;

  return (
    <LoginRecommendModalContent
      dontShowAgain={dontShowAgain}
      setDontShowAgain={setDontShowAgain}
      onDismiss={handleDismiss}
      onLogin={handleLogin}
    />
  );
}

interface LoginRecommendModalContentProps {
  dontShowAgain: boolean;
  setDontShowAgain: (v: boolean) => void;
  onDismiss: () => void;
  onLogin: () => void;
}

/**
 * 모달 본체 — useModalA11y 호출이 mount 시점에만 일어나도록 분리.
 * a11y: 트리거 ref 가 없는 자동 노출 모달이므로 focus return 은 생략. [Assumption]
 */
function LoginRecommendModalContent({
  dontShowAgain,
  setDontShowAgain,
  onDismiss,
  onLogin,
}: LoginRecommendModalContentProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y({ ref: dialogRef, onClose: onDismiss });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/40" onClick={onDismiss} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-recommend-title"
        className="relative w-full max-w-sm rounded-t-2xl bg-white p-6 shadow-xl dark:bg-zinc-900 sm:rounded-2xl mx-4 outline-none"
      >
        <h2 id="login-recommend-title" className="mb-2 text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Google로 로그인하면 더 편리해요
        </h2>
        <p className="mb-4 text-sm text-zinc-500">
          로그인하면 내 프로젝트를 만들고 직접 공유할 수 있습니다.
        </p>

        <label className="mb-4 flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={(e) => setDontShowAgain(e.target.checked)}
          />
          다시 보지 않기
        </label>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onLogin}
            className="rounded-full bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            Google로 로그인
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-full py-2.5 text-sm text-zinc-600 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            지금은 둘러보기
          </button>
        </div>
      </div>
    </div>
  );
}
