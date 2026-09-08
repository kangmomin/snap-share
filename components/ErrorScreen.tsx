"use client";

import { ApiError } from "@/lib/api/client";
import { loginUrl } from "@/lib/api/use-me";
import { usePathname } from "next/navigation";

interface ErrorScreenProps {
  error?: unknown;
  compact?: boolean;
  message: string;
  onRetry: () => void;
}

/** 풀스크린 에러 상태 — 세션 확인 실패 등 페이지 진입 자체가 막힌 경우에 사용 */
export function ErrorScreen({ message, onRetry, error, compact = false }: ErrorScreenProps) {
  const pathname = usePathname();
  const unauthorized = error instanceof ApiError && error.status === 401;
  const Container = compact ? "div" : "main";
  return (
    <Container role="alert" className={`flex ${compact ? "" : "min-h-screen"} flex-col items-center justify-center gap-3 bg-zinc-50 p-8 text-center dark:bg-zinc-950`}>
      <p className="font-medium text-red-500">{unauthorized ? "로그인 세션이 만료되었습니다." : message}</p>
      {unauthorized && <a href={loginUrl(pathname)} className="underline">다시 로그인</a>}
      <button
        type="button"
        onClick={onRetry}
        className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
      >
        다시 시도
      </button>
    </Container>
  );
}
