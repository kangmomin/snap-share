import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getProjectBySlug } from "@/lib/projects";
import { verifyGuestCookie } from "@/lib/guest-session";
import { getOwnerAccessToken, OwnerTokenRevokedError } from "@/lib/owner-token";
import { getFileStream } from "@/lib/drive";
import { mapDriveError } from "@/lib/drive-error";

export const runtime = "nodejs";

// googleapis 응답 스트림을 Web ReadableStream 으로 변환
function nodeStreamToWeb(nodeStream: NodeJS.ReadableStream): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on("data", (chunk: Buffer | string) => {
        controller.enqueue(
          typeof chunk === "string" ? Buffer.from(chunk) : chunk
        );
      });
      nodeStream.on("end", () => controller.close());
      nodeStream.on("error", (err) => controller.error(err));
    },
    cancel() {
      const destroyable = nodeStream as NodeJS.ReadableStream & { destroy?: () => void };
      destroyable.destroy?.();
    },
  });
}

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
    let driveAuth: Parameters<typeof getFileStream>[0];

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

    const { stream, mimeType, name } = await getFileStream(driveAuth, fileId);
    const webStream = nodeStreamToWeb(stream);
    const filename = encodeURIComponent(name);

    return new NextResponse(webStream, {
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    if (err instanceof OwnerTokenRevokedError) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "소유자 인증이 만료되었습니다" },
        { status: 401 }
      );
    }
    console.error("[/api/s/[slug]/files/[fileId]/raw] Drive error:", err);
    const { status, code, message } = mapDriveError(err);
    return NextResponse.json({ error: code, message }, { status });
  }
}
