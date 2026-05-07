import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { listImages } from "@/lib/drive";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  // JWT 에서 서버 전용 accessToken 획득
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

  const { searchParams } = req.nextUrl;
  const folderId = searchParams.get("folderId");
  const pageToken = searchParams.get("pageToken") ?? undefined;
  const pageSize = Number(searchParams.get("pageSize") ?? "50");

  if (!folderId) {
    return NextResponse.json({ error: "folderId is required" }, { status: 400 });
  }

  // Drive API query injection 방지: 영숫자와 _- 만 허용
  if (!/^[a-zA-Z0-9_-]+$/.test(folderId)) {
    return NextResponse.json({ error: "Invalid folderId" }, { status: 400 });
  }

  try {
    const result = await listImages(
      token.accessToken,
      folderId,
      pageSize,
      pageToken
    );
    return NextResponse.json(result);
  } catch (err) {
    console.error("[/api/files] Drive API error:", err);
    return NextResponse.json(
      { error: "Failed to list files" },
      { status: 500 }
    );
  }
}
