import { NextRequest, NextResponse } from "next/server";
import { getProject, updateProject, deleteProject } from "@/lib/projects";
import { requireSession } from "@/lib/route-auth";
import { z } from "zod";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

const UpdateProjectSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  shareMode: z.enum(["token", "public"]).optional(),
  purpose: z.enum(["download", "select"]).optional(),
  // drive.file scope 재선택: Picker 결과 folderId
  folderId: z.string().min(10).max(120).optional(),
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

  const updated = await updateProject(projectId, guard.userId, parsed.data);
  if (!updated) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  return NextResponse.json(updated);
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
