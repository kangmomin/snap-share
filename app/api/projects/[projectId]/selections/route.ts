import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/route-auth";
import { getProject } from "@/lib/projects";
import { listProjectSelections } from "@/lib/selections";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

export interface SelectionVote {
  /** 평가자 식별 — share_codes.memo (없으면 code 끝 4자리) */
  voter: string;
  liked: boolean;
  rating: number | null;
  updatedAt: string;
}

export interface SelectionAggregate {
  driveFileId: string;
  fileName: string;
  totalLikes: number;
  /** rating 1~5 별 카운트 (null 평가는 제외) */
  ratingDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
  averageRating: number | null;
  votes: SelectionVote[];
}

/**
 * 평가자 라벨 — memo 우선, 없으면 코드 마지막 4자리 (식별자 누설 최소화).
 */
function voterLabel(memo: string | null, code: string): string {
  if (memo && memo.trim().length > 0) return memo;
  return `code-${code.slice(-4)}`;
}

export async function GET(_req: NextRequest, ctx: RouteContext) {
  const guard = await requireSession();
  if (guard instanceof NextResponse) return guard;

  const { projectId } = await ctx.params;
  const project = await getProject(projectId, guard.userId);
  if (!project) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const rows = await listProjectSelections(projectId, guard.userId);

  // 이미지별로 그룹핑 + 집계
  const byFile = new Map<string, SelectionAggregate>();
  for (const r of rows) {
    let agg = byFile.get(r.driveFileId);
    if (!agg) {
      agg = {
        driveFileId: r.driveFileId,
        fileName: r.fileName,
        totalLikes: 0,
        ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        averageRating: null,
        votes: [],
      };
      byFile.set(r.driveFileId, agg);
    }

    if (r.liked) agg.totalLikes += 1;
    if (r.rating !== null && r.rating >= 1 && r.rating <= 5) {
      agg.ratingDistribution[r.rating as 1 | 2 | 3 | 4 | 5] += 1;
    }
    agg.votes.push({
      voter: voterLabel(r.codeMemo, r.codeLabel),
      liked: r.liked,
      rating: r.rating,
      updatedAt: r.updatedAt.toISOString(),
    });
  }

  // averageRating 계산 (rating 이 부여된 평가만 평균)
  for (const agg of byFile.values()) {
    let sum = 0;
    let count = 0;
    for (const star of [1, 2, 3, 4, 5] as const) {
      sum += star * agg.ratingDistribution[star];
      count += agg.ratingDistribution[star];
    }
    agg.averageRating = count > 0 ? Number((sum / count).toFixed(2)) : null;
  }

  // fileName 순 정렬
  const aggregates = Array.from(byFile.values()).sort((a, b) =>
    a.fileName.localeCompare(b.fileName)
  );

  return NextResponse.json({
    projectId,
    purpose: project.purpose,
    totalImages: aggregates.length,
    aggregates,
  });
}
