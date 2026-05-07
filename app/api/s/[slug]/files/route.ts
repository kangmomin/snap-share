import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getProjectBySlug } from "@/lib/projects";
import { verifyGuestCookie } from "@/lib/guest-session";
import { getOwnerAccessToken, OwnerTokenRevokedError } from "@/lib/owner-token";
import { listImages } from "@/lib/drive";
import { mapDriveError } from "@/lib/drive-error";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ slug: string }>;
};

export async function GET(req: NextRequest, ctx: RouteContext) {
  const { slug } = await ctx.params;

  const project = await getProjectBySlug(slug);
  if (!project) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  // 인증: owner 세션 또는 게스트 쿠키 중 하나 통과
  const session = await auth();
  const isOwner = session?.user?.id === project.userId;

  if (!isOwner) {
    const guest = await verifyGuestCookie(project.id);
    if (!guest) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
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
      const accessToken = await getOwnerAccessToken(project.userId);
      driveAuth = { accessToken };
    }

    const result = await listImages(driveAuth, project.folderId, pageSize, pageToken);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof OwnerTokenRevokedError) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "소유자 인증이 만료되었습니다" },
        { status: 401 }
      );
    }
    console.error("[/api/s/[slug]/files] Drive API error:", err);
    const { status, code, message } = mapDriveError(err);
    return NextResponse.json({ error: code, message }, { status });
  }
}
