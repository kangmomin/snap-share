import { google } from "googleapis";

export interface DriveImage {
  id: string;
  name: string;
  mimeType: string;
  /** 그리드용 썸네일 (~400px) */
  thumbnailUrl: string;
  /** 릴스용 썸네일 (~2000px) */
  fullUrl: string;
}

export interface ListImagesResult {
  images: DriveImage[];
  nextPageToken: string | null;
}

/** Drive API 인증 옵션 — token 모드(소유자) 또는 apiKey 모드(공개 폴더) */
export type DriveAuth =
  | { accessToken: string }
  | { apiKey: string };

/**
 * thumbnailLink 의 =s220 을 원하는 크기로 교체한다.
 *
 * Drive 가 반환하는 thumbnailLink 는 보통 `...=s220` 형태이지만, 향후 쿼리
 * 파라미터(`?...`) 가 붙는 케이스에도 대응하도록 정규식을 확장한다.
 * 예: `https://lh3.googleusercontent.com/.../=s220?authuser=0`
 */
function resizeThumbnail(link: string | null | undefined, size: number): string {
  if (!link) return "";
  return link.replace(/=s\d+(\?.*)?$/, `=s${size}$1`);
}

/** Google Drive 클라이언트를 auth 옵션에 따라 초기화한다 */
function getDriveClient(auth: DriveAuth) {
  if ("accessToken" in auth) {
    const oAuth2 = new google.auth.OAuth2();
    oAuth2.setCredentials({ access_token: auth.accessToken });
    return google.drive({ version: "v3", auth: oAuth2 });
  }
  // API key 모드
  return google.drive({ version: "v3", auth: auth.apiKey });
}

/**
 * 폴더 직속 image/* 파일을 페이지 단위로 조회한다.
 *
 * @param auth      인증 수단: { accessToken } 또는 { apiKey }
 * @param folderId  Google Drive 폴더 ID
 * @param pageSize  한 번에 가져올 최대 파일 수 (기본 50)
 * @param pageToken 이전 페이지의 nextPageToken
 */
export async function listImages(
  auth: DriveAuth,
  folderId: string,
  pageSize = 50,
  pageToken?: string
): Promise<ListImagesResult> {
  const drive = getDriveClient(auth);

  const res = await drive.files.list({
    q: `'${folderId}' in parents and mimeType contains 'image/' and trashed = false`,
    fields:
      "nextPageToken, files(id, name, mimeType, thumbnailLink)",
    pageSize,
    pageToken,
    orderBy: "name",
  });

  const files = res.data.files ?? [];
  const images: DriveImage[] = files
    .filter((f): f is typeof f & { id: string; name: string; mimeType: string } =>
      Boolean(f.id && f.name && f.mimeType)
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      thumbnailUrl: resizeThumbnail(f.thumbnailLink, 400),
      fullUrl: resizeThumbnail(f.thumbnailLink, 2000),
    }));

  return {
    images,
    nextPageToken: res.data.nextPageToken ?? null,
  };
}

/**
 * Node ReadableStream 을 Web ReadableStream 으로 변환한다.
 * route handler 에서 googleapis 응답을 NextResponse 본문으로 전달할 때 사용.
 */
export function nodeStreamToWeb(
  nodeStream: NodeJS.ReadableStream
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on("data", (chunk: Buffer | string) => {
        controller.enqueue(
          typeof chunk === "string" ? Buffer.from(chunk) : chunk
        );
      });
      nodeStream.on("end", () => controller.close());
      nodeStream.on("error", (err) => controller.error(err));
    },
    cancel() {
      const destroyable = nodeStream as NodeJS.ReadableStream & { destroy?: () => void };
      destroyable.destroy?.();
    },
  });
}

/**
 * Drive 파일의 바이너리 스트림을 반환한다.
 * route handler 에서 프록시 스트리밍에 사용된다.
 */
export async function getFileStream(
  auth: DriveAuth,
  fileId: string
): Promise<{ stream: NodeJS.ReadableStream; mimeType: string; name: string }> {
  const drive = getDriveClient(auth);

  // 메타데이터 조회 (mimeType, name)
  const meta = await drive.files.get({
    fileId,
    fields: "id, name, mimeType",
  });

  const mimeType = meta.data.mimeType ?? "application/octet-stream";
  const name = meta.data.name ?? fileId;

  // 파일 바이너리 다운로드
  const res = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "stream" }
  );

  return { stream: res.data as NodeJS.ReadableStream, mimeType, name };
}
