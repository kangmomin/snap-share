import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { getOwnerAccessToken, OwnerTokenRevokedError } from "@/lib/owner-token";
import { listImages } from "@/lib/drive";
import { mapDriveError } from "@/lib/drive-error";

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
    let driveAuth: Parameters<typeof listImages>[0];

    if (project.shareMode === "public") {
      const apiKey = process.env.GOOGLE_API_KEY;
      if (!apiKey) {
        return NextResponse.json(
          { error: "GOOGLE_API_KEY 가 설정되지 않아 public 모드를 사용할 수 없습니다" },
          { status: 500 }
        );
      }
      driveAuth = { apiKey };
    } else {
      const accessToken = await getOwnerAccessToken(session.user.id);
      driveAuth = { accessToken };
    }

    const result = await listImages(driveAuth, project.folderId, pageSize, pageToken);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof OwnerTokenRevokedError) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "재로그인이 필요합니다" },
        { status: 401 }
      );
    }
    console.error("[/api/projects/[projectId]/files] Drive API error:", err);
    const { status, code, message } = mapDriveError(err);
    return NextResponse.json({ error: code, message }, { status });
  }
}
