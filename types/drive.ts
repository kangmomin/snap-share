// Drive 이미지 타입 — Go 백엔드 /api/**/files 응답 형태.
// (기존 lib/drive.ts 에서 추출 — 서버 구현은 server/internal/drive 로 이동)

export interface DriveImage {
  id: string;
  name: string;
  mimeType: string;
  /** 그리드용 썸네일 (~400px) */
  thumbnailUrl: string;
  /** 릴스용 썸네일 (~1600px) */
  fullUrl: string;
  size?: string;
  capturedAt?: string;
  modifiedTime?: string;
  folderPath?: string;
  rawUrl?: string;
  previewUrl?: string;
}

export interface ListImagesResult {
  images: DriveImage[];
  nextPageToken: string | null;
  folders?: DriveImage[];
  breadcrumbs?: { id: string; name: string; path: string }[];
}
