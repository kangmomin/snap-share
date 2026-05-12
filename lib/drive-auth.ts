import { NextResponse } from "next/server";
import type { DriveAuth } from "@/lib/drive";
import { mapDriveError } from "@/lib/drive-error";

interface ProjectAuthInput {
  shareMode: "token" | "public";
}

/**
 * 프로젝트의 Drive API 인증 수단을 결정한다.
 * 현재 앱은 'public' 모드만 지원하며 GOOGLE_API_KEY 로 '링크가 있는 모든
 * 사용자' 폴더에만 접근한다. 레거시 'token' 모드 row 는 더 이상 지원되지 않아
 * 410 응답을 반환한다 — 사용자는 프로젝트 설정에서 폴더 URL 을 재입력해
 * public 모드로 마이그레이션할 수 있다.
 *
 * 반환 타입: 정상 → DriveAuth, 즉시 응답 필요 → NextResponse
 */
export function resolveDriveAuth(
  project: ProjectAuthInput
): DriveAuth | NextResponse {
  if (project.shareMode !== "public") {
    return NextResponse.json(
      {
        error: "LEGACY_TOKEN_MODE",
        message:
          "이 프로젝트는 더 이상 지원되지 않는 모드입니다. 프로젝트 설정에서 폴더 URL 을 다시 입력해 공개 폴더 모드로 전환해주세요.",
      },
      { status: 410 }
    );
  }

  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "GOOGLE_API_KEY 가 설정되지 않았습니다" },
      { status: 500 }
    );
  }
  return { apiKey };
}

/**
 * Drive API 호출 중 발생한 에러를 표준 NextResponse 로 변환한다.
 * GaxiosError 401/403/404 → 매핑된 코드/메시지, 그 외 → 500.
 */
export function driveErrorResponse(
  err: unknown,
  _ownerRevokedMessage?: string,
  logTag?: string
): NextResponse {
  if (logTag) console.error(`[${logTag}] Drive API error:`, err);
  const { status, code, message } = mapDriveError(err);
  return NextResponse.json({ error: code, message }, { status });
}
