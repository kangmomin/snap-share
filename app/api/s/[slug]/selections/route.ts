import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getProjectBySlug } from "@/lib/projects";
import { verifyGuestCookie } from "@/lib/guest-session";
import {
  upsertSelection,
  listGuestSelections,
} from "@/lib/selections";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ slug: string }>;
};

const PostSchema = z.object({
  driveFileId: z.string().min(1).max(255),
  fileName: z.string().min(1).max(512),
  liked: z.boolean(),
  rating: z.number().int().min(1).max(5).nullable(),
});

/**
 * 게스트 컨텍스트 해석 — owner 가 아닌 게스트만 접근 허용 (codeId 필요).
 * - owner 세션: 403 (관리자는 평가하지 않는다)
 * - 게스트 쿠키 없음: 401
 * - 미존재 프로젝트: 404
 * - 셀렉용 프로젝트가 아님: 400
 */
async function resolveGuest(slug: string) {
  const project = await getProjectBySlug(slug);
  if (!project) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }
  if (project.purpose !== "select") {
    return NextResponse.json(
      { error: "NOT_SELECT_PROJECT", message: "셀렉용 프로젝트가 아닙니다." },
      { status: 400 }
    );
  }

  const session = await auth();
  const isOwner = session?.user?.id === project.userId;
  if (isOwner) {
    return NextResponse.json(
      {
        error: "OWNER_FORBIDDEN",
        message: "관리자는 평가할 수 없습니다. 게스트 코드로 접속하세요.",
      },
      { status: 403 }
    );
  }

  const guest = await verifyGuestCookie(project.id);
  if (!guest) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return { project, codeId: guest.codeId };
}

export async function GET(_req: NextRequest, ctx: RouteContext) {
  const { slug } = await ctx.params;
  const guard = await resolveGuest(slug);
  if (guard instanceof NextResponse) return guard;

  const rows = await listGuestSelections(guard.project.id, guard.codeId);
  return NextResponse.json({ selections: rows });
}

export async function POST(req: NextRequest, ctx: RouteContext) {
  const { slug } = await ctx.params;
  const guard = await resolveGuest(slug);
  if (guard instanceof NextResponse) return guard;

  const body = (await req.json().catch(() => null)) as unknown;
  const parsed = PostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "BAD_REQUEST", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const row = await upsertSelection({
    projectId: guard.project.id,
    codeId: guard.codeId,
    ...parsed.data,
  });

  return NextResponse.json(row);
}
