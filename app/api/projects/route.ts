import { NextRequest, NextResponse } from "next/server";
import { listProjects, createProject, ProjectValidationError } from "@/lib/projects";
import { requireSession } from "@/lib/route-auth";
import { z } from "zod";

export const runtime = "nodejs";

const CreateProjectSchema = z.object({
  title: z.string().min(1).max(120),
  // Picker 도입 후 folderId 가 1차 입력. 레거시 호환을 위해 folderUrl 도 허용한다.
  folderId: z.string().min(10).max(120).optional(),
  folderUrl: z.string().min(1).optional(),
  shareMode: z.enum(["token", "public"]).optional(),
  purpose: z.enum(["download", "select"]).optional(),
}).refine((d) => d.folderId || d.folderUrl, {
  message: "folderId 또는 folderUrl 중 하나는 필수입니다.",
  path: ["folderId"],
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
