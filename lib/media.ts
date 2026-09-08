import type { DriveImage } from "@/types/drive";

export function fileURL(
  base: string,
  image: DriveImage,
  kind: "raw" | "preview",
) {
  return (
    (kind === "raw" ? image.rawUrl : image.previewUrl) ??
    `${base}/${encodeURIComponent(image.id)}/${kind}${image.folderPath ? `?${new URLSearchParams({ path: image.folderPath })}` : ""}`
  );
}
export function captureDay(image: DriveImage) {
  return image.capturedAt
    ? image.capturedAt.slice(0, 10).replaceAll(":", "-")
    : "촬영일 없음";
}
export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return "용량 미상";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
