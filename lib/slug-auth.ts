import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getProjectBySlug } from "@/lib/projects";
import { verifyGuestCookie } from "@/lib/guest-session";

type Project = NonNullable<Awaited<ReturnType<typeof getProjectBySlug>>>;

/**
 * /api/s/[slug]/* 라우트 공통 가드.
 * - slug 로 프로젝트 조회 후, owner 세션 또는 게스트 쿠키 중 하나가 통과해야 한다.
 * - 통과: { project } 반환
 * - 미존재: 404, 미인증: 401
 */
export async function requireSlugAccess(
  slug: string
): Promise<{ project: Project } | NextResponse> {
  const project = await getProjectBySlug(slug);
  if (!project) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const session = await auth();
  const isOwner = session?.user?.id === project.userId;

  if (!isOwner) {
    const guest = await verifyGuestCookie(project.id);
    if (!guest) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  return { project };
}
