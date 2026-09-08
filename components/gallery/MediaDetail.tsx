"use client";

import { useRef, useState, type RefObject } from "react";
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
      className="flex h-full min-h-0 w-full flex-col gap-2 text-white"
      data-media-viewer
      data-zoom={zoom}
    >
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto">
        {canPlay ? (
          image.mimeType.startsWith("video/") ? (
            <video
              controls
              playsInline
              preload="metadata"
              src={preview}
              className="max-h-full max-w-full"
              aria-label={`${image.name} 동영상`}
            />
          ) : (
            <iframe
              src={preview}
              title={`${image.name} PDF`}
              className="h-full min-h-64 w-full bg-white"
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
              className="max-h-full max-w-full object-contain"
            />
          </div>
        )}
      </div>
      <div
        className="flex flex-wrap items-center justify-center gap-2 text-sm"
        data-viewer-controls
      >
        {isImage && (
          <>
            <button
              className="min-h-11 min-w-11 rounded border border-white/30 px-2"
              disabled={zoom <= 1}
              onClick={() => setZoom((v) => Math.max(1, v - 0.5))}
              aria-label="축소"
            >
              −
            </button>
            <button
              className="min-h-11 rounded border border-white/30 px-3"
              onClick={() => setZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              className="min-h-11 min-w-11 rounded border border-white/30 px-2"
              disabled={zoom >= 4}
              onClick={() => setZoom((v) => Math.min(4, v + 0.5))}
              aria-label="확대"
            >
              +
            </button>
            {allowOriginal && (
              <button
                className="min-h-11 rounded border border-white/30 px-3"
                aria-pressed={original}
                onClick={() => setOriginal((v) => !v)}
              >
                {original ? "미리보기로 전환" : "원본 디테일"}
              </button>
            )}
          </>
        )}
        {!isImage && !canPlay && (
          <p>이 파일의 전체 미리보기에는 원본 다운로드 권한이 필요합니다.</p>
        )}
        {canPlay && (
          <a
            className="min-h-11 p-3 underline"
            href={preview}
            target="_blank"
            rel="noreferrer"
          >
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
      className="fixed inset-0 z-50 flex flex-col bg-zinc-950 p-4 text-white"
    >
      <div className="flex items-center justify-between">
        <h2>{images.length === 1 ? "파일 크게 보기" : "두 사진 비교"}</h2>
        <button className="min-h-11 px-4" onClick={onClose}>
          비교 닫기
        </button>
      </div>
      <div
        className={`grid min-h-0 flex-1 grid-cols-1 gap-4 ${images.length > 1 ? "sm:grid-cols-2" : ""}`}
      >
        {images.slice(0, 2).map((image) => (
          <section key={image.id} className="flex min-h-0 flex-col">
            <h3 className="truncate py-2">{image.name}</h3>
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
