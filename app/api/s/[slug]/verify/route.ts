import { NextRequest, NextResponse } from "next/server";
import { verifyCode } from "@/lib/share-codes";
import { issueGuestCookie } from "@/lib/guest-session";
import { z } from "zod";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ slug: string }>;
};

const VerifySchema = z.object({
  code: z.string().min(1),
});

export async function POST(req: NextRequest, ctx: RouteContext) {
  const { slug } = await ctx.params;

  const body = (await req.json().catch(() => null)) as unknown;
  const parsed = VerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "BAD_REQUEST" },
      { status: 400 }
    );
  }

  const result = await verifyCode(slug, parsed.data.code);
  if (!result.ok) {
    // 만료와 무효(존재하지 않거나 revoke됨)를 구분하여 클라이언트가 메시지를 다르게 노출할 수 있게 한다.
    return NextResponse.json(
      { error: result.reason },
      { status: 401 }
    );
  }

  const cookie = await issueGuestCookie(result.project.id, result.codeId);

  const response = NextResponse.json({ ok: true });
  response.cookies.set(cookie.name, cookie.value, {
    ...(cookie.options as Parameters<typeof response.cookies.set>[2]),
  });

  return response;
}
