import { NextRequest, NextResponse } from "next/server";
import {
  getProject,
  updateProject,
  deleteProject,
  ProjectValidationError,
} from "@/lib/projects";
import { requireSession } from "@/lib/route-auth";
import { z } from "zod";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

const UpdateProjectSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  // 신규 모드는 public 만 허용 (레거시 token 모드 row 의 마이그레이션용)
  shareMode: z.enum(["public"]).optional(),
  purpose: z.enum(["download", "select"]).optional(),
  // 폴더 URL 재입력 (Drive 폴더 변경)
  folderUrl: z.string().min(1).optional(),
});

export async function GET(_req: NextRequest, ctx: RouteContext) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const { projectId } = await ctx.params;
  const project = await getProject(projectId, guard.userId);

  if (!project) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  return NextResponse.json(project);
}

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const { projectId } = await ctx.params;
  const body = (await req.json().catch(() => null)) as unknown;
  const parsed = UpdateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "BAD_REQUEST", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const updated = await updateProject(projectId, guard.userId, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Not Found" }, { status: 404 });
    }
    return NextResponse.json(updated);
  } catch (err) {
    if (err instanceof ProjectValidationError) {
      return NextResponse.json(
        { error: "VALIDATION", message: err.userMessage },
        { status: err.statusCode }
      );
    }
    console.error("[PATCH /api/projects/[id]] unexpected error:", err);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, ctx: RouteContext) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const { projectId } = await ctx.params;
  const deleted = await deleteProject(projectId, guard.userId);

  if (!deleted) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  return new NextResponse(null, { status: 204 });
}
