/** API 에러 — status 와 서버 error 코드를 보존한다 */
export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Go 백엔드 /api/* 호출 공통 헬퍼.
 * 실패 시 body 의 {error, message} 를 ApiError 로 정규화해 throw 한다.
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as
      | { error?: string; message?: string }
      | null;
    throw new ApiError(
      res.status,
      body?.error ?? "UNKNOWN",
      body?.message ?? body?.error ?? `요청 실패 (${res.status})`
    );
  }
  // 204/205 및 빈 body 는 undefined 로 (json 파싱 reject 방지)
  if (res.status === 204 || res.status === 205) {
    return undefined as T;
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
