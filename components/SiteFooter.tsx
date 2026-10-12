import Link from "next/link";

/** 정책 링크가 있는 공통 푸터 */
export function SiteFooter({ width = "max-w-6xl" }: { width?: string }) {
  return (
    <footer className="border-t border-zinc-200/70 dark:border-zinc-800/80">
      <div
        className={`mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-sm text-zinc-500 sm:px-6 dark:text-zinc-400 ${width}`}
      >
        <p>© snap-share</p>
        <nav aria-label="정책" className="flex items-center gap-1">
          <Link
            href="/policy#privacy"
            className="rounded-md px-2 py-1 hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            개인정보처리방침
          </Link>
          <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
            ·
          </span>
          <Link
            href="/policy#terms"
            className="rounded-md px-2 py-1 hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            이용약관
          </Link>
        </nav>
      </div>
    </footer>
  );
}
