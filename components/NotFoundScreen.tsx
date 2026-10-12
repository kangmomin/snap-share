import Link from "next/link";
import { SearchX } from "lucide-react";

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
  className = "flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-8 text-center",
}: NotFoundScreenProps) {
  return (
    <main className={className}>
      <span className="mb-1 flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
        <SearchX className="size-6" />
      </span>
      <p className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
        {title}
      </p>
      {subtitle && <p className="muted">{subtitle}</p>}
      {actionHref && actionLabel && (
        <Link href={actionHref} className="btn btn-primary mt-2">
          {actionLabel}
        </Link>
      )}
    </main>
  );
}
