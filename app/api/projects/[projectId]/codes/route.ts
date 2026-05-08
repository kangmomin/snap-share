import { NextRequest, NextResponse } from "next/server";
import { listCodes, issueCode } from "@/lib/share-codes";
import { requireSession } from "@/lib/route-auth";
import { z } from "zod";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

const IssueCodeSchema = z.object({
  memo: z.string().optional(),
  expiresAt: z.string().datetime().optional().nullable(),
});

export async function GET(_req: NextRequest, ctx: RouteContext) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const { projectId } = await ctx.params;
  const codes = await listCodes(projectId, guard.userId);
  return NextResponse.json(codes);
}

export async function POST(req: NextRequest, ctx: RouteContext) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const { projectId } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as unknown;
  const parsed = IssueCodeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "BAD_REQUEST", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const expiresAt = parsed.data.expiresAt
    ? new Date(parsed.data.expiresAt)
    : null;

  const code = await issueCode(projectId, guard.userId, {
    memo: parsed.data.memo,
    expiresAt,
  });

  if (!code) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  return NextResponse.json(code, { status: 201 });
}
