import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getProjectBySlug } from "@/lib/projects";
import { verifyGuestCookie } from "@/lib/guest-session";
import { getFileStream, nodeStreamToWeb } from "@/lib/drive";
import { resolveDriveAuth, driveErrorResponse } from "@/lib/drive-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ slug: string; fileId: string }>;
};

export async function GET(req: NextRequest, ctx: RouteContext) {
  const { slug, fileId } = await ctx.params;

  if (!/^[a-zA-Z0-9_-]+$/.test(fileId)) {
    return NextResponse.json({ error: "Invalid fileId" }, { status: 400 });
  }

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
    return driveErrorResponse(err, "소유자 인증이 만료되었습니다", "/api/s/[slug]/files/[fileId]/raw");
  }
}
