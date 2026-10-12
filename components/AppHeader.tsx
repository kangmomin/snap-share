import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

interface AppHeaderProps {
  /** 지정하면 로고 대신 뒤로 가기 링크를 보여준다 */
  back?: { href: string; label: string };
  /** 가운데(뒤로 가기 옆) 제목 — 페이지의 h1 로 렌더된다 */
  title?: ReactNode;
  actions?: ReactNode;
  /** 콘텐츠 폭에 맞춘 max-width 클래스 */
  width?: string;
}

/** 페이지 상단 공통 헤더 — 스크롤해도 따라오는 반투명 바 */
export function AppHeader({
  back,
  title,
  actions,
  width = "max-w-6xl",
}: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200/70 bg-white/80 backdrop-blur-md supports-[backdrop-filter]:bg-white/70 dark:border-zinc-800/80 dark:bg-zinc-950/80 dark:supports-[backdrop-filter]:bg-zinc-950/70">
      <div
        className={`mx-auto flex h-16 items-center justify-between gap-3 px-4 sm:px-6 ${width}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {back ? (
            <Link
              href={back.href}
              className="btn btn-ghost -ml-2 max-w-[60vw] min-w-0 shrink-0 px-3 sm:max-w-xs"
            >
              <ArrowLeft className="size-4 shrink-0" />
              {/* 기존 "← 대시보드" 링크 이름을 보조기기에서도 그대로 유지 */}
              <span className="sr-only">{"← "}</span>
              <span className="truncate">{back.label}</span>
            </Link>
          ) : (
            <Link
              href="/dashboard"
              aria-label="snap-share 대시보드"
              className="shrink-0 rounded-lg"
            >
              <Image
                src="/logo-wordmark.svg"
                alt="snap-share"
                width={140}
                height={32}
                priority
              />
            </Link>
          )}
          {title && (
            <>
              <span
                aria-hidden="true"
                className="h-5 w-px shrink-0 bg-zinc-200 dark:bg-zinc-800"
              />
              <h1 className="truncate px-1 text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                {title}
              </h1>
            </>
          )}
        </div>
        {actions && (
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
