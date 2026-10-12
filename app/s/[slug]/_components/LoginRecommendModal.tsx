"use client";

import { useCallback, useRef, useState } from "react";
import { loginUrl } from "@/lib/api/use-me";
import { useModalA11y } from "@/lib/use-modal-a11y";

const DISMISSED_KEY = "snapshare_login_dismissed";

function isDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try { return !!localStorage.getItem(DISMISSED_KEY); } catch { return false; }
}

export function LoginRecommendModal() {
  // Mounted after the client fetches gallery access. Storage is optional.
  const [isVisible, setIsVisible] = useState(() => !isDismissed());
  const [dontShowAgain, setDontShowAgain] = useState(false);

  const handleDismiss = useCallback(() => {
    if (dontShowAgain) {
      try { localStorage.setItem(DISMISSED_KEY, "1"); } catch { /* Storage is optional. */ }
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
      <div className="absolute inset-0 bg-zinc-950/50 backdrop-blur-sm" onClick={onDismiss} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-recommend-title"
        className="relative w-full max-w-sm rounded-t-3xl border border-zinc-200/80 bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-lift outline-none sm:mx-4 sm:rounded-2xl sm:pb-6 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <h2 id="login-recommend-title" className="mb-2 text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Google로 로그인하면 더 편리해요
        </h2>
        <p className="mb-4 text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
          로그인하면 내 프로젝트를 만들고 직접 공유할 수 있습니다.
        </p>

        <label className="mb-4 flex min-h-11 items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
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
            className="btn btn-primary w-full"
          >
            Google로 로그인
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="btn btn-ghost w-full"
          >
            지금은 둘러보기
          </button>
        </div>
      </div>
    </div>
  );
}
