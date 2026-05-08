import { NextRequest, NextResponse } from "next/server";
import { listImages } from "@/lib/drive";
import { resolveDriveAuth, driveErrorResponse } from "@/lib/drive-auth";
import { requireSlugAccess } from "@/lib/slug-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ slug: string }>;
};

export async function GET(req: NextRequest, ctx: RouteContext) {
  const { slug } = await ctx.params;
  const guard = await requireSlugAccess(slug);
  if (guard instanceof NextResponse) return guard;
  const { project } = guard;

  const { searchParams } = req.nextUrl;
  const pageToken = searchParams.get("pageToken") ?? undefined;
  const pageSize = Number(searchParams.get("pageSize") ?? "50");

  try {
    const driveAuth = await resolveDriveAuth(project);
    if (driveAuth instanceof NextResponse) return driveAuth;

    const result = await listImages(driveAuth, project.folderId, pageSize, pageToken);
    return NextResponse.json(result);
  } catch (err) {
    return driveErrorResponse(err, "소유자 인증이 만료되었습니다", "/api/s/[slug]/files");
  }
}
