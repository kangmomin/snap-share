import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

/**
 * route handler 에서 사용할 세션 가드.
 * - 인증된 사용자: { userId } 반환
 * - 미인증     : NextResponse(401) 반환
 *
 * 호출부 패턴:
 *   const guard = await requireSession();
 *   if (guard instanceof NextResponse) return guard;
 *   const { userId } = guard;
 */
export async function requireSession(): Promise<
  { userId: string } | NextResponse
> {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return { userId: session.user.id };
}
