import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { getFileStream } from "@/lib/drive";

export const runtime = "nodejs";

// googleapis 응답 스트림을 Web ReadableStream 으로 변환하는 헬퍼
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
  params: Promise<{ fileId: string }>;
};

export async function GET(req: NextRequest, ctx: RouteContext) {
  // Next.js 15+ 에서 params 는 Promise
  const { fileId } = await ctx.params;

  // Drive API ID injection 방지: 영숫자와 _- 만 허용
  if (!/^[a-zA-Z0-9_-]+$/.test(fileId)) {
    return NextResponse.json({ error: "Invalid fileId" }, { status: 400 });
  }

  const token = await getToken({
    req,
    secret: process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET,
  });

  if (!token?.accessToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (token.error === "RefreshAccessTokenError") {
    return NextResponse.json(
      { error: "AccessTokenExpired" },
      { status: 401 }
    );
  }

  try {
    const { stream, mimeType, name } = await getFileStream(
      { accessToken: token.accessToken },
      fileId
    );

    // Node.js ReadableStream → Web ReadableStream 변환
    const webStream = nodeStreamToWeb(stream);

    const filename = encodeURIComponent(name);
    return new NextResponse(webStream, {
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
        // 브라우저 캐시 허용 (개인 데이터이므로 private)
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    console.error("[/api/files/raw] Drive download error:", err);
    return NextResponse.json(
      { error: "Failed to download file" },
      { status: 500 }
    );
  }
}
