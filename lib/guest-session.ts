import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const COOKIE_PREFIX = "snapshare_guest_";
const TOKEN_EXPIRY_SECONDS = 60 * 60 * 24; // 24시간

function getSecret(): Uint8Array {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET is not set");
  return new TextEncoder().encode(secret);
}

function cookieName(projectId: string): string {
  return `${COOKIE_PREFIX}${projectId}`;
}

/**
 * 게스트 쿠키 값과 옵션을 생성한다 (Set-Cookie 용).
 * 실제 쿠키 설정은 호출자(route handler 또는 server action)가 담당한다.
 */
export async function issueGuestCookie(
  projectId: string,
  codeId: string
): Promise<{ name: string; value: string; options: Record<string, unknown> }> {
  const secret = getSecret();

  const jwt = await new SignJWT({ projectId, codeId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_EXPIRY_SECONDS}s`)
    .sign(secret);

  return {
    name: cookieName(projectId),
    value: jwt,
    options: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      maxAge: TOKEN_EXPIRY_SECONDS,
      path: "/",
    },
  };
}

/**
 * 요청 쿠키에서 게스트 JWT 를 검증한다.
 * 유효하면 { codeId } 반환, 없거나 만료/변조 시 null 반환.
 */
export async function verifyGuestCookie(
  projectId: string
): Promise<{ codeId: string } | null> {
  try {
    const cookieStore = await cookies();
    const name = cookieName(projectId);
    const cookie = cookieStore.get(name);
    if (!cookie) return null;

    const secret = getSecret();
    const { payload } = await jwtVerify(cookie.value, secret);

    // payload 안의 projectId 가 요청한 projectId 와 일치하는지 검증
    if (
      typeof payload.projectId !== "string" ||
      payload.projectId !== projectId ||
      typeof payload.codeId !== "string"
    ) {
      return null;
    }

    return { codeId: payload.codeId };
  } catch {
    return null;
  }
}
