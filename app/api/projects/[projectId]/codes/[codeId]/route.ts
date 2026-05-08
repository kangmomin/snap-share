import { NextRequest, NextResponse } from "next/server";
import { updateCode, revokeCode } from "@/lib/share-codes";
import { requireSession } from "@/lib/route-auth";
import { z } from "zod";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ projectId: string; codeId: string }>;
};

const UpdateCodeSchema = z.object({
  memo: z.string().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const { projectId, codeId } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as unknown;
  const parsed = UpdateCodeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "BAD_REQUEST", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const expiresAt =
    parsed.data.expiresAt !== undefined
      ? parsed.data.expiresAt
        ? new Date(parsed.data.expiresAt)
        : null
      : undefined;

  const updated = await updateCode(codeId, projectId, guard.userId, {
    memo: parsed.data.memo,
    expiresAt,
  });

  if (!updated) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  return NextResponse.json(updated);
}

export async function DELETE(_req: NextRequest, ctx: RouteContext) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const { projectId, codeId } = await ctx.params;
  const revoked = await revokeCode(codeId, projectId, guard.userId);

  if (!revoked) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  return new NextResponse(null, { status: 204 });
}
