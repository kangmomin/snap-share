"use client";

import { TriangleAlert } from "lucide-react";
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
    <Container
      role="alert"
      className={`flex flex-col items-center justify-center gap-4 p-8 text-center ${
        compact
          ? "card"
          : "min-h-screen bg-background"
      }`}
    >
      <span className="flex size-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
        <TriangleAlert className="size-6" />
      </span>
      <p className="font-medium text-zinc-900 dark:text-zinc-50">
        {unauthorized ? "로그인 세션이 만료되었습니다." : message}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {unauthorized && (
          <a href={loginUrl(pathname)} className="btn btn-secondary">
            다시 로그인
          </a>
        )}
        <button type="button" onClick={onRetry} className="btn btn-primary">
          다시 시도
        </button>
      </div>
    </Container>
  );
}
