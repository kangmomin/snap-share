import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { listImages } from "@/lib/drive";
import { resolveDriveAuth, driveErrorResponse } from "@/lib/drive-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

export async function GET(req: NextRequest, ctx: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId } = await ctx.params;
  const project = await getProject(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const { searchParams } = req.nextUrl;
  const pageToken = searchParams.get("pageToken") ?? undefined;
  const pageSize = Number(searchParams.get("pageSize") ?? "50");

  try {
    const driveAuth = await resolveDriveAuth(project);
    if (driveAuth instanceof NextResponse) return driveAuth;

    const result = await listImages(driveAuth, project.folderId, pageSize, pageToken);
    return NextResponse.json(result);
  } catch (err) {
    return driveErrorResponse(err, "재로그인이 필요합니다", "/api/projects/[projectId]/files");
  }
}
