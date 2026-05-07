import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { GaxiosError } from "gaxios";
import { listImages } from "@/lib/drive";

export const runtime = "nodejs";

type DriveErrorCode = "FORBIDDEN" | "NOT_FOUND" | "UNAUTHORIZED" | "UNKNOWN";

/** googleapis 가 throw 하는 GaxiosError 의 status 를 우리 에러 코드/HTTP 상태로 매핑 */
function mapDriveError(err: unknown): {
  status: number;
  code: DriveErrorCode;
  message: string;
} {
  if (err instanceof GaxiosError) {
    const httpStatus = err.status ?? (typeof err.code === "number" ? err.code : err.response?.status);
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

export async function GET(req: NextRequest) {
  // JWT 에서 서버 전용 accessToken 획득
  const token = await getToken({
    req,
    secret: process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET,
  });

  if (!token?.accessToken) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "로그인이 필요합니다" },
      { status: 401 }
    );
  }

  if (token.error === "RefreshAccessTokenError") {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "AccessTokenExpired" },
      { status: 401 }
    );
  }

  const { searchParams } = req.nextUrl;
  const folderId = searchParams.get("folderId");
  const pageToken = searchParams.get("pageToken") ?? undefined;
  const pageSize = Number(searchParams.get("pageSize") ?? "50");

  if (!folderId) {
    return NextResponse.json(
      { error: "BAD_REQUEST", message: "folderId is required" },
      { status: 400 }
    );
  }

  // Drive API query injection 방지: 영숫자와 _- 만 허용
  if (!/^[a-zA-Z0-9_-]+$/.test(folderId)) {
    return NextResponse.json(
      { error: "BAD_REQUEST", message: "Invalid folderId" },
      { status: 400 }
    );
  }

  try {
    const result = await listImages(
      { accessToken: token.accessToken },
      folderId,
      pageSize,
      pageToken
    );
    return NextResponse.json(result);
  } catch (err) {
    console.error("[/api/files] Drive API error:", err);
    const { status, code, message } = mapDriveError(err);
    return NextResponse.json({ error: code, message }, { status });
  }
}
