"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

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

  function handleDismiss() {
    if (dontShowAgain) {
      localStorage.setItem(DISMISSED_KEY, "1");
    }
    setIsVisible(false);
  }

  function handleLogin() {
    void signIn("google");
  }

  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/40" onClick={handleDismiss} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-recommend-title"
        className="relative w-full max-w-sm rounded-t-2xl bg-white p-6 shadow-xl dark:bg-zinc-900 sm:rounded-2xl mx-4"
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
            onClick={handleLogin}
            className="rounded-full bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            Google로 로그인
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="rounded-full py-2.5 text-sm text-zinc-600 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            지금은 둘러보기
          </button>
        </div>
      </div>
    </div>
  );
}
