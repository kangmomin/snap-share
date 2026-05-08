import { NextResponse } from "next/server";
import type { DriveAuth } from "@/lib/drive";
import { getOwnerAccessToken, OwnerTokenRevokedError } from "@/lib/owner-token";
import { mapDriveError } from "@/lib/drive-error";

interface ProjectAuthInput {
  shareMode: "token" | "public";
  userId: string;
}

/**
 * 프로젝트의 shareMode 에 따라 Drive API 인증 수단을 결정한다.
 * - public: GOOGLE_API_KEY 미설정 시 NextResponse(500) 반환
 * - token : 소유자 access token 조회 (만료 시 자동 갱신)
 *
 * 반환 타입: 정상 → DriveAuth, 즉시 응답 필요 → NextResponse
 * (호출부에서 `if (auth instanceof NextResponse) return auth;` 패턴으로 사용)
 */
export async function resolveDriveAuth(
  project: ProjectAuthInput
): Promise<DriveAuth | NextResponse> {
  if (project.shareMode === "public") {
    const apiKey = process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "GOOGLE_API_KEY 가 설정되지 않아 public 모드를 사용할 수 없습니다" },
        { status: 500 }
      );
    }
    return { apiKey };
  }

  const accessToken = await getOwnerAccessToken(project.userId);
  return { accessToken };
}

/**
 * Drive API 호출 중 발생한 에러를 표준 NextResponse 로 변환한다.
 * - OwnerTokenRevokedError → 401
 * - GaxiosError 401/403/404 → 매핑된 코드/메시지
 * - 그 외 → 500
 */
export function driveErrorResponse(
  err: unknown,
  ownerRevokedMessage = "재로그인이 필요합니다",
  logTag?: string
): NextResponse {
  if (err instanceof OwnerTokenRevokedError) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: ownerRevokedMessage },
      { status: 401 }
    );
  }
  if (logTag) console.error(`[${logTag}] Drive API error:`, err);
  const { status, code, message } = mapDriveError(err);
  return NextResponse.json({ error: code, message }, { status });
}
