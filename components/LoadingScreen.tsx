import { Spinner } from "./Spinner";

interface LoadingScreenProps {
  label?: string;
  className?: string;
}

/** 풀스크린 로딩 스피너 — 페이지/쿼리 로딩 중 공통으로 사용 */
export function LoadingScreen({
  label = "로딩 중",
  className = "flex min-h-screen items-center justify-center bg-zinc-50 dark:bg-zinc-950",
}: LoadingScreenProps) {
  return (
    <main className={className}>
      <Spinner label={label} />
    </main>
  );
}
