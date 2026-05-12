import { NextRequest, NextResponse } from "next/server";
import { listProjects, createProject, ProjectValidationError } from "@/lib/projects";
import { requireSession } from "@/lib/route-auth";
import { z } from "zod";

export const runtime = "nodejs";

const CreateProjectSchema = z.object({
  title: z.string().min(1).max(120),
  folderUrl: z.string().min(1),
  // 신규 프로젝트는 항상 public 모드 — '링크 공유 + API key' 흐름.
  // 레거시 호환을 위해 schema 에는 남기지만 token 모드는 더 이상 지원되지 않는다.
  shareMode: z.enum(["public"]).optional(),
  purpose: z.enum(["download", "select"]).optional(),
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
    // ProjectValidationError 는 statusCode + userMessage 를 보존해 응답
    if (err instanceof ProjectValidationError) {
      return NextResponse.json(
        { error: "VALIDATION", message: err.userMessage },
        { status: err.statusCode }
      );
    }
    console.error("[POST /api/projects] unexpected error:", err);
    const message = err instanceof Error ? err.message : "생성 실패";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
