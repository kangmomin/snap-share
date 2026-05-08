import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { getFileStream, nodeStreamToWeb } from "@/lib/drive";
import { resolveDriveAuth, driveErrorResponse } from "@/lib/drive-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ projectId: string; fileId: string }>;
};

export async function GET(req: NextRequest, ctx: RouteContext) {
  const { projectId, fileId } = await ctx.params;

  if (!/^[a-zA-Z0-9_-]+$/.test(fileId)) {
    return NextResponse.json({ error: "Invalid fileId" }, { status: 400 });
  }

  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const project = await getProject(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  try {
    const driveAuth = await resolveDriveAuth(project);
    if (driveAuth instanceof NextResponse) return driveAuth;

    const { stream, mimeType, name } = await getFileStream(driveAuth, fileId);
    const filename = encodeURIComponent(name);

    return new NextResponse(nodeStreamToWeb(stream), {
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    return driveErrorResponse(err, "재로그인이 필요합니다", "/api/projects/[projectId]/files/[fileId]/raw");
  }
}
