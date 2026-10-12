"use client";

import { useRef, useState, type RefObject } from "react";
import { ExternalLink, Minus, Plus, X } from "lucide-react";
import type { DriveImage } from "@/types/drive";
import { fileURL } from "@/lib/media";
import { useModalA11y } from "@/lib/use-modal-a11y";
import { ImagePreview } from "./ImagePreview";

export function MediaDetail({
  image,
  allowOriginal = false,
  rawEndpointBase = "",
  onRefresh,
}: {
  image: DriveImage;
  allowOriginal?: boolean;
  rawEndpointBase?: string;
  onRefresh?: () => Promise<unknown>;
}) {
  const [zoom, setZoom] = useState(1);
  const [original, setOriginal] = useState(false);
  const isImage = image.mimeType.startsWith("image/");
  const canPlay =
    allowOriginal &&
    (image.mimeType.startsWith("video/") ||
      image.mimeType === "application/pdf");
  const preview = fileURL(rawEndpointBase, image, "preview");
  return (
    <div
      className="relative flex h-full min-h-0 w-full flex-col text-white"
      data-media-viewer
      data-zoom={zoom}
    >
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto overscroll-contain">
        {canPlay ? (
          image.mimeType.startsWith("video/") ? (
            <video
              controls
              playsInline
              preload="metadata"
              src={preview}
              className="max-h-full max-w-full rounded-lg"
              aria-label={`${image.name} 동영상`}
            />
          ) : (
            <iframe
              src={preview}
              title={`${image.name} PDF`}
              className="h-full min-h-64 w-full rounded-lg bg-white"
            />
          )
        ) : (
          <div
            style={{
              width: `${zoom * 100}%`,
              height: `${zoom * 100}%`,
              flexShrink: 0,
            }}
            className="flex items-center justify-center"
          >
            <ImagePreview
              key={`${image.id}:${original && allowOriginal}:${image.fullUrl}`}
              src={original && allowOriginal ? preview : image.fullUrl}
              fallbackSrc={image.thumbnailUrl}
              alt={image.name}
              onRefresh={onRefresh}
              className="h-full w-full object-contain"
            />
          </div>
        )}
      </div>
      <div
        className={
          isImage
            ? "absolute bottom-[var(--viewer-controls-bottom,0.75rem)] left-1/2 z-10 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-0.5 rounded-full bg-black/50 p-0.5 text-sm shadow-lg ring-1 ring-white/15 backdrop-blur-md"
            : "flex shrink-0 flex-wrap items-center justify-center gap-1.5 px-3 py-2 text-sm"
        }
        data-viewer-controls
      >
        {isImage && (
          <>
            <button
              className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full text-white transition-colors hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent"
              disabled={zoom <= 1}
              onClick={() => setZoom((v) => Math.max(1, v - 0.5))}
              aria-label="축소"
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <button
              className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full text-white transition-colors hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent min-w-16 px-2 text-xs font-medium tabular-nums"
              onClick={() => setZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full text-white transition-colors hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent"
              disabled={zoom >= 4}
              onClick={() => setZoom((v) => Math.min(4, v + 0.5))}
              aria-label="확대"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
            {allowOriginal && (
              <button
                className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full text-white transition-colors hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent px-3.5 text-xs font-medium aria-pressed:bg-white aria-pressed:text-zinc-900 aria-pressed:hover:bg-white/90"
                aria-pressed={original}
                onClick={() => setOriginal((v) => !v)}
              >
                {original ? "미리보기로 전환" : "원본 디테일"}
              </button>
            )}
          </>
        )}
        {!isImage && !canPlay && (
          <p className="max-w-sm px-4 text-center text-white/70">
            이 파일의 전체 미리보기에는 원본 다운로드 권한이 필요합니다.
          </p>
        )}
        {canPlay && (
          <a
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-white/10 px-4 text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-white/20"
            href={preview}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            별도 창에서 열기
          </a>
        )}
      </div>
    </div>
  );
}

export function CompareDialog({
  images,
  onClose,
  allowOriginal,
  rawEndpointBase,
  triggerRef,
}: {
  images: DriveImage[];
  onClose: () => void;
  allowOriginal: boolean;
  rawEndpointBase: string;
  triggerRef?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModalA11y({ ref, onClose, triggerRef });
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={images.length === 1 ? "파일 크게 보기" : "사진 비교"}
      tabIndex={-1}
      className="fixed inset-x-0 top-0 z-50 flex h-dvh flex-col gap-2 bg-zinc-950 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] text-white outline-none sm:gap-3 sm:px-4 sm:pt-4 sm:pb-4"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 pl-2">
        <h2 className="text-base font-semibold tracking-tight">
          {images.length === 1 ? "파일 크게 보기" : "두 사진 비교"}
        </h2>
        <button
          className="flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-white/10 px-4 text-sm text-white ring-1 ring-white/15 transition-colors hover:bg-white/20"
          onClick={onClose}
        >
          <X className="size-4" aria-hidden="true" />
          비교 닫기
        </button>
      </div>
      <div
        className={`grid min-h-0 flex-1 auto-rows-[minmax(0,1fr)] grid-cols-1 gap-2 sm:gap-4 ${images.length > 1 ? "sm:grid-cols-2" : ""}`}
      >
        {images.slice(0, 2).map((image) => (
          <section
            key={image.id}
            className="flex min-h-0 flex-col overflow-hidden rounded-2xl bg-black ring-1 ring-white/10"
          >
            <h3 className="shrink-0 truncate px-3 py-2 text-sm font-medium text-white/80">
              {image.name}
            </h3>
            <MediaDetail
              image={image}
              allowOriginal={allowOriginal}
              rawEndpointBase={rawEndpointBase}
            />
          </section>
        ))}
      </div>
    </div>
  );
}
