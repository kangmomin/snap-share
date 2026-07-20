import Link from "next/link";

interface NotFoundScreenProps {
  title: string;
  subtitle?: string;
  actionHref?: string;
  actionLabel?: string;
  className?: string;
}

/** 풀스크린 not-found 상태 — 프로젝트/갤러리를 찾을 수 없을 때 사용 */
export function NotFoundScreen({
  title,
  subtitle,
  actionHref,
  actionLabel,
  className = "flex min-h-screen flex-col items-center justify-center gap-3 bg-zinc-50 p-8 text-center dark:bg-zinc-950",
}: NotFoundScreenProps) {
  return (
    <main className={className}>
      <p className="font-medium text-zinc-900 dark:text-zinc-50">{title}</p>
      {subtitle && <p className="text-sm text-zinc-500">{subtitle}</p>}
      {actionHref && actionLabel && (
        <Link
          href={actionHref}
          className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {actionLabel}
        </Link>
      )}
    </main>
  );
}
