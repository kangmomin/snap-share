import { NextRequest, NextResponse } from "next/server";
import { getFileStream, nodeStreamToWeb } from "@/lib/drive";
import { driveErrorResponse } from "@/lib/drive-auth";
import { requireSlugAccess } from "@/lib/slug-auth";
import { getOwnerAccessToken } from "@/lib/owner-token";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ slug: string; fileId: string }>;
};

export async function GET(_req: NextRequest, ctx: RouteContext) {
  const { slug, fileId } = await ctx.params;

  if (!/^[a-zA-Z0-9_-]+$/.test(fileId)) {
    return NextResponse.json({ error: "Invalid fileId" }, { status: 400 });
  }

  const guard = await requireSlugAccess(slug);
  if (guard instanceof NextResponse) return guard;
  const { project } = guard;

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
    return driveErrorResponse(err, "소유자 인증이 만료되었습니다", "/api/s/[slug]/files/[fileId]/raw");
  }
}
