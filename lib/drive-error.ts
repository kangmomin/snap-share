import { GaxiosError } from "gaxios";

export type DriveErrorCode = "FORBIDDEN" | "NOT_FOUND" | "UNAUTHORIZED" | "UNKNOWN";

/** googleapis 가 throw 하는 GaxiosError 의 status 를 우리 에러 코드/HTTP 상태로 매핑 */
export function mapDriveError(err: unknown): {
  status: number;
  code: DriveErrorCode;
  message: string;
} {
  if (err instanceof GaxiosError) {
    const httpStatus =
      err.status ?? (typeof err.code === "number" ? err.code : err.response?.status);
    if (httpStatus === 403) {
      return {
        status: 403,
        code: "FORBIDDEN",
        message: "이 폴더에 접근 권한이 없습니다",
      };
    }
    if (httpStatus === 404) {
      return {
        status: 404,
        code: "NOT_FOUND",
        message: "폴더를 찾을 수 없습니다",
      };
    }
    if (httpStatus === 401) {
      return {
        status: 401,
        code: "UNAUTHORIZED",
        message: "인증이 만료되었습니다",
      };
    }
  }
  return {
    status: 500,
    code: "UNKNOWN",
    message: "Drive API 호출에 실패했습니다",
  };
}
