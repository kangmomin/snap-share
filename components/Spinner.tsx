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
        size === "sm" ? "h-8 w-8" : "h-10 w-10"
      } animate-spin rounded-full border-4 border-zinc-300 border-t-zinc-700`}
      role="status"
      aria-label={label}
    />
  );
}
