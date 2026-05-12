import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { getFileStream, nodeStreamToWeb } from "@/lib/drive";
import { driveErrorResponse } from "@/lib/drive-auth";
import { getOwnerAccessToken } from "@/lib/owner-token";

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
    // raw 스트리밍은 shareMode 와 무관하게 항상 owner accessToken 으로 받는다.
    // API key + alt=media 는 Drive 가 googleusercontent.com 으로 302 redirect 하므로
    // 클라이언트가 타 도메인으로 이동하는 사고가 난다.
    const accessToken = await getOwnerAccessToken(project.userId);

    const { stream, mimeType, name } = await getFileStream({ accessToken }, fileId);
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
