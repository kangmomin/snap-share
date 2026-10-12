"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";

interface ImagePreviewProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  className: string;
  lazy?: boolean;
  onRefresh?: () => Promise<unknown>;
}

/** Mount with a URL key so fresh Drive URLs reset failed/loading state. */
export function ImagePreview({ src, fallbackSrc, alt, className, lazy, onRefresh }: ImagePreviewProps) {
  const [failed, setFailed] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [retried, setRetried] = useState(false);
  const current = [src, fallbackSrc].find((url) => url && !failed.includes(url));

  if (!current) {
    return (
      <span className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-zinc-500 dark:text-zinc-400">
        <ImageOff className="size-6 opacity-70" aria-hidden="true" />
        <span>{alt ? `${alt}: ` : ""}미리보기를 불러올 수 없습니다</span>
        {onRefresh && !retried && (
          <button type="button" className="btn btn-secondary" onClick={async () => {
            setRetried(true);
            await onRefresh();
            setFailed([]);
          }}>미리보기 다시 시도</button>
        )}
      </span>
    );
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={current} alt={alt} className={className} loading={lazy ? "lazy" : undefined}
        decoding="async" draggable={false} onLoad={() => setLoaded(true)}
        onError={() => { setLoaded(false); setFailed((old) => [...old, current]); }} />
      {!lazy && !loaded && <span aria-label="미리보기 불러오는 중" className="absolute h-10 w-10 animate-spin rounded-full border-2 border-white/25 border-t-white" />}
    </>
  );
}
