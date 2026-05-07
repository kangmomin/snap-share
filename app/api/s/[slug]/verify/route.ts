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
  if (!result) {
    return NextResponse.json(
      { error: "INVALID_OR_EXPIRED" },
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
