import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { listProjects, createProject } from "@/lib/projects";
import { z } from "zod";

export const runtime = "nodejs";

const CreateProjectSchema = z.object({
  title: z.string().min(1).max(120),
  folderUrl: z.string().min(1),
  shareMode: z.enum(["token", "public"]).optional(),
});

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await listProjects(session.user.id);
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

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
      userId: session.user.id,
      ...parsed.data,
    });
    return NextResponse.json(project, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "생성 실패";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
