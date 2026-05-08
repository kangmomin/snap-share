import { NextRequest, NextResponse } from "next/server";
import { getFileStream, nodeStreamToWeb } from "@/lib/drive";
import { resolveDriveAuth, driveErrorResponse } from "@/lib/drive-auth";
import { requireSlugAccess } from "@/lib/slug-auth";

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
