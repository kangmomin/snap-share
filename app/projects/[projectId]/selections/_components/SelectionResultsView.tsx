"use client";

import { useMemo, useState } from "react";

interface RawRow {
  driveFileId: string;
  fileName: string;
  liked: boolean;
  rating: number | null;
  updatedAt: string;
  codeMemo: string | null;
  codeLabel: string;
}

interface SelectionResultsViewProps {
  projectId: string;
  initialRows: RawRow[];
}

interface Aggregate {
  driveFileId: string;
  fileName: string;
  totalLikes: number;
  ratingDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
  averageRating: number | null;
  votes: { voter: string; liked: boolean; rating: number | null; updatedAt: string }[];
}

type SortKey = "name" | "likes" | "average";

function voterLabel(memo: string | null, code: string): string {
  if (memo && memo.trim().length > 0) return memo;
  return `code-${code.slice(-4)}`;
}

function aggregate(rows: RawRow[]): Aggregate[] {
  const byFile = new Map<string, Aggregate>();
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
      updatedAt: r.updatedAt,
    });
  }
  for (const agg of byFile.values()) {
    let sum = 0;
    let count = 0;
    for (const star of [1, 2, 3, 4, 5] as const) {
      sum += star * agg.ratingDistribution[star];
      count += agg.ratingDistribution[star];
    }
    agg.averageRating = count > 0 ? Number((sum / count).toFixed(2)) : null;
  }
  return Array.from(byFile.values());
}

export function SelectionResultsView({ initialRows }: SelectionResultsViewProps) {
  const [sortKey, setSortKey] = useState<SortKey>("name");

  const aggregates = useMemo(() => {
    const list = aggregate(initialRows);
    if (sortKey === "name") {
      list.sort((a, b) => a.fileName.localeCompare(b.fileName));
    } else if (sortKey === "likes") {
      list.sort((a, b) => b.totalLikes - a.totalLikes || a.fileName.localeCompare(b.fileName));
    } else {
      list.sort((a, b) => {
        const av = a.averageRating ?? -1;
        const bv = b.averageRating ?? -1;
        return bv - av || a.fileName.localeCompare(b.fileName);
      });
    }
    return list;
  }, [initialRows, sortKey]);

  // 평가자 라벨 set — 상단 요약용
  const voterCount = useMemo(() => {
    const s = new Set<string>();
    for (const r of initialRows) s.add(voterLabel(r.codeMemo, r.codeLabel));
    return s.size;
  }, [initialRows]);

  if (aggregates.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-300 p-12 text-center dark:border-zinc-700">
        <p className="text-zinc-500">아직 평가가 없습니다.</p>
        <p className="mt-1 text-sm text-zinc-400">
          공유 코드로 들어온 게스트가 좋아요나 별점을 부여하면 여기에 표시됩니다.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 요약 + 정렬 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="text-sm text-zinc-600 dark:text-zinc-300">
          평가된 이미지 <strong>{aggregates.length}</strong>개 · 평가자{" "}
          <strong>{voterCount}</strong>명
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="sort-key" className="text-xs text-zinc-500">
            정렬
          </label>
          <select
            id="sort-key"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="rounded border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="name">이름순</option>
            <option value="likes">좋아요순</option>
            <option value="average">평균 별점순</option>
          </select>
        </div>
      </div>

      {/* 결과 카드 */}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {aggregates.map((agg) => (
          <li
            key={agg.driveFileId}
            className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <h3
              className="mb-2 truncate font-medium text-zinc-900 dark:text-zinc-50"
              title={agg.fileName}
            >
              {agg.fileName}
            </h3>
            <div className="mb-3 flex items-center gap-3 text-sm">
              <span className="flex items-center gap-1 text-red-500">
                ♡ <strong>{agg.totalLikes}</strong>
              </span>
              <span className="flex items-center gap-1 text-yellow-600 dark:text-yellow-400">
                ★{" "}
                <strong>
                  {agg.averageRating !== null ? agg.averageRating.toFixed(2) : "-"}
                </strong>
              </span>
              <span className="text-xs text-zinc-400">
                ({agg.votes.length}명 평가)
              </span>
            </div>

            {/* 별점 분포 막대 */}
            <RatingDistributionBars distribution={agg.ratingDistribution} />

            {/* 평가자 목록 (접기 가능) */}
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
                평가자별 보기
              </summary>
              <ul className="mt-2 flex flex-col gap-1.5 text-xs">
                {agg.votes.map((v, i) => (
                  <li
                    key={`${v.voter}-${i}`}
                    className="flex items-center justify-between gap-2 rounded bg-zinc-50 px-2 py-1.5 dark:bg-zinc-800"
                  >
                    <span className="truncate text-zinc-700 dark:text-zinc-300">
                      {v.voter}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {v.liked && <span className="text-red-500">♡</span>}
                      {v.rating !== null && (
                        <span className="text-yellow-600 dark:text-yellow-400">
                          ★{v.rating}
                        </span>
                      )}
                      {!v.liked && v.rating === null && (
                        <span className="text-zinc-400">-</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RatingDistributionBars({
  distribution,
}: {
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}) {
  const max = Math.max(
    1,
    distribution[1],
    distribution[2],
    distribution[3],
    distribution[4],
    distribution[5]
  );
  return (
    <div className="flex flex-col gap-0.5">
      {([5, 4, 3, 2, 1] as const).map((star) => {
        const count = distribution[star];
        const pct = (count / max) * 100;
        return (
          <div key={star} className="flex items-center gap-1.5 text-xs">
            <span className="w-4 shrink-0 text-yellow-600 dark:text-yellow-400">★{star}</span>
            <div className="h-2 flex-1 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
              <div
                className="h-full bg-yellow-400"
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
            </div>
            <span className="w-5 shrink-0 text-right text-zinc-500">{count}</span>
          </div>
        );
      })}
    </div>
  );
}
