import { NextRequest, NextResponse } from "next/server";
import { listProjects, createProject } from "@/lib/projects";
import { requireSession } from "@/lib/route-auth";
import { z } from "zod";

export const runtime = "nodejs";

const CreateProjectSchema = z.object({
  title: z.string().min(1).max(120),
  folderUrl: z.string().min(1),
  shareMode: z.enum(["token", "public"]).optional(),
});

export async function GET() {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const result = await listProjects(guard.userId);
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const body = (await req.json().catch(() => null)) as unknown;
  const parsed = CreateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "BAD_REQUEST", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const project = await createProject({
      userId: guard.userId,
      ...parsed.data,
    });
    return NextResponse.json(project, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "생성 실패";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
