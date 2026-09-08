import { apiFetch, ApiError } from "./client";

/** The server checks again under its project lock; no preflight count can go stale. */
export async function updateWithDownloadConfirmation<T>(
  path: string,
  body: Record<string, unknown>,
): Promise<T | null> {
  const update = (interruptDownloads = false) =>
    apiFetch<T>(path, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        ...(interruptDownloads ? { interruptDownloads: true } : {}),
      }),
    });
  try {
    return await update();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "DOWNLOADS_ACTIVE")
      throw error;
    if (
      !window.confirm(
        `${error.message}\n진행 중인 전송과 ZIP 생성을 중단한 뒤 변경합니다. 이미 받은 파일은 유지됩니다.`,
      )
    )
      return null;
    return update(true);
  }
}
