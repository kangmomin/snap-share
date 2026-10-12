interface SpinnerProps {
  /** sm = h-8 w-8, lg(기본) = h-10 w-10 */
  size?: "sm" | "lg";
  label?: string;
}

/** 원형 로딩 스피너 primitive */
export function Spinner({ size = "lg", label = "로딩 중" }: SpinnerProps) {
  return (
    <div
      className={`${
        size === "sm" ? "h-8 w-8 border-[3px]" : "h-10 w-10 border-4"
      } animate-spin rounded-full border-brand-100 border-t-brand-600 dark:border-zinc-800 dark:border-t-brand-400`}
      role="status"
      aria-label={label}
    />
  );
}
