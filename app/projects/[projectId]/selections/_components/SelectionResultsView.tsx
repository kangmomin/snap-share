"use client";

import { useMemo, useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { apiFetch } from "@/lib/api/client";
import { saveBlob } from "@/lib/download";
import { csvCell } from "@/lib/export";
import type { DriveImage } from "@/types/drive";
import { ImagePreview } from "@/components/gallery/ImagePreview";
const DownloadDialog = dynamic(() =>
  import("@/components/gallery/DownloadDialog").then((m) => m.DownloadDialog),
);
const CompareDialog = dynamic(() =>
  import("@/components/gallery/MediaDetail").then((m) => m.CompareDialog),
);

export interface RawRow {
  codeId: string;
  driveFileId: string;
  fileName: string;
  liked: boolean;
  rating: number | null;
  updatedAt: string;
  codeMemo: string | null;
  codeLabel: string;
  folderPath?: string;
}

interface SelectionResultsViewProps {
  projectId: string;
  initialRows: RawRow[];
  participants?: Participant[];
  canDownload?: boolean;
}

export interface Participant {
  codeId: string;
  label: string;
  submittedAt?: string | null;
  revokedAt?: string | null;
  selectionCount?: number;
  lastActiveAt?: string | null;
}

interface Aggregate {
  driveFileId: string;
  fileName: string;
  totalLikes: number;
  folderPath: string;
  ratingDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
  averageRating: number | null;
  votes: {
    codeId: string;
    voter: string;
    liked: boolean;
    rating: number | null;
    updatedAt: string;
  }[];
}

type SortKey = "name" | "likes" | "average";

function voterLabel(memo: string | null, code: string): string {
  if (memo && memo.trim().length > 0) return memo;
  return code;
}

function aggregate(rows: RawRow[]): Aggregate[] {
  const byFile = new Map<string, Aggregate>();
  for (const r of rows) {
    if (!r.liked && r.rating === null) continue;
    let agg = byFile.get(r.driveFileId);
    if (!agg) {
      agg = {
        driveFileId: r.driveFileId,
        fileName: r.fileName,
        folderPath: r.folderPath ?? "",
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
      codeId: r.codeId,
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

export function SelectionResultsView({
  projectId,
  initialRows,
  participants: providedParticipants,
  canDownload = true,
}: SelectionResultsViewProps) {
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [codeFilter, setCodeFilter] = useState("");
  const [minimum, setMinimum] = useState(0);
  const [unanimous, setUnanimous] = useState(false);
  const [comparison, setComparison] = useState(false);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [download, setDownload] = useState(false);
  const [preview, setPreview] = useState<DriveImage>();
  const [copiedNames, setCopiedNames] = useState("");
  const [message, setMessage] = useState("");
  const [withoutExtension, setWithoutExtension] = useState(false);
  const participants = useMemo<Participant[]>(
    () =>
      providedParticipants ?? [
        ...new Map(
          initialRows.map((row) => [
            row.codeId,
            {
              codeId: row.codeId,
              label: voterLabel(row.codeMemo, row.codeLabel),
            },
          ]),
        ).values(),
      ],
    [providedParticipants, initialRows],
  );
  const eligible = useMemo(
    () => participants.filter((person) => !person.revokedAt),
    [participants],
  );
  const grouped = useMemo(() => aggregate(initialRows), [initialRows]);
  const aggregates = useMemo(() => {
    const list = grouped.filter(
      (item) =>
        (!codeFilter ||
          item.votes.some((vote) => vote.codeId === codeFilter)) &&
        (minimum === 0 ||
          item.votes.some(
            (vote) =>
              (!codeFilter || vote.codeId === codeFilter) &&
              (vote.rating ?? 0) >= minimum,
          )) &&
        (!unanimous ||
          (eligible.length > 0 &&
            eligible.every((person) =>
              item.votes.some(
                (vote) => vote.codeId === person.codeId && vote.liked,
              ),
            ))),
    );
    list.sort((a, b) => {
      const tie =
        a.fileName.localeCompare(b.fileName, "ko", { numeric: true }) ||
        a.driveFileId.localeCompare(b.driveFileId);
      return sortKey === "likes"
        ? b.totalLikes - a.totalLikes || tie
        : sortKey === "average"
          ? (b.averageRating ?? -1) - (a.averageRating ?? -1) || tie
          : tie;
    });
    return list;
  }, [grouped, sortKey, codeFilter, minimum, unanimous, eligible]);
  const voterCount = new Set(
    initialRows
      .filter((row) => row.liked || row.rating !== null)
      .map((row) => row.codeId),
  ).size;
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(aggregates.length / 24) - 1),
  );
  const visible = aggregates.slice(currentPage * 24, (currentPage + 1) * 24);
  const media = useQuery({
    queryKey: [
      "selection-media",
      projectId,
      visible
        .map(
          (item) => `${item.driveFileId}:${item.folderPath}:${item.fileName}`,
        )
        .join("|"),
    ],
    queryFn: ({ signal }) =>
      apiFetch<{
        files: { id: string; status: string; image?: DriveImage }[];
        checkedAt: string;
      }>(`/api/projects/${projectId}/files/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          files: visible.map((item) => ({
            id: item.driveFileId,
            path: item.folderPath,
            name: item.fileName,
          })),
        }),
        signal,
      }),
    enabled: visible.length > 0,
    staleTime: 30_000,
    retry: false,
  });
  const available = new Map(media.data?.files.map((file) => [file.id, file]));
  const selectedImages = visible.flatMap((item) =>
    selected.has(item.driveFileId) && available.get(item.driveFileId)?.image
      ? [available.get(item.driveFileId)!.image!]
      : [],
  );
  const closePreview = useCallback(() => setPreview(undefined), []);
  function names() {
    return aggregates.map((item) =>
      withoutExtension ? item.fileName.replace(/\.[^.]+$/, "") : item.fileName,
    );
  }
  function exportFile(format: "csv" | "json" | "txt") {
    const content =
      format === "json"
        ? JSON.stringify(
            {
              exportedAt: new Date().toISOString(),
              participants,
              results: aggregates,
            },
            null,
            2,
          )
        : format === "txt"
          ? names().join("\n")
          : "\uFEFF" +
            [
              ["파일명", "좋아요", "평균 별점", "평가자 수"],
              ...aggregates.map((item) => [
                item.fileName,
                item.totalLikes,
                item.averageRating,
                item.votes.length,
              ]),
            ]
              .map((row) => row.map(csvCell).join(","))
              .join("\r\n");
    saveBlob(
      new Blob([content], {
        type:
          format === "json" ? "application/json" : "text/plain;charset=utf-8",
      }),
      `snap-share-results.${format}`,
    );
  }
  async function copyNames() {
    const value = names().join(", ");
    try {
      await navigator.clipboard.writeText(value);
      setMessage("파일명 목록을 복사했습니다.");
    } catch {
      setCopiedNames(value);
      setMessage("아래 목록을 직접 선택해 복사해 주세요.");
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-white p-4 dark:bg-zinc-900">
        <p className="text-sm">
          평가된 이미지 <strong>{grouped.length}</strong>개 · 평가자{" "}
          <strong>{voterCount}</strong>명 · 필터 결과 {aggregates.length}개
        </p>
        <label className="text-sm">
          정렬{" "}
          <select
            id="sort-key"
            value={sortKey}
            onChange={(e) => {
              setSortKey(e.target.value as SortKey);
              setPage(0);
              setSelected(new Set());
            }}
            className="min-h-11 rounded border bg-transparent px-2"
          >
            <option value="name">이름순</option>
            <option value="likes">좋아요순</option>
            <option value="average">평균 별점순</option>
          </select>
        </label>
        <label className="text-sm">
          평가자{" "}
          <select
            aria-label="결과 평가자 필터"
            value={codeFilter}
            onChange={(e) => {
              setCodeFilter(e.target.value);
              setPage(0);
            }}
            className="min-h-11 rounded border bg-transparent px-2"
          >
            <option value="">모든 평가자</option>
            {participants.map((person) => (
              <option key={person.codeId} value={person.codeId}>
                {person.label} ({person.codeId.slice(0, 8)})
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          별점{" "}
          <select
            aria-label="결과 최소 별점"
            value={minimum}
            onChange={(e) => {
              setMinimum(Number(e.target.value));
              setPage(0);
            }}
            className="min-h-11 rounded border bg-transparent px-2"
          >
            <option value={0}>제한 없음</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}점 이상
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={unanimous}
            onChange={(e) => {
              setUnanimous(e.target.checked);
              setPage(0);
            }}
          />
          모두 좋아요
        </label>
        <p className="w-full text-xs text-zinc-500">
          전체 동의는 회수되지 않은 {eligible.length}개 코드 기준이며 미평가자도
          포함합니다. 동점은 파일명, 파일 ID 순으로 정렬합니다.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button
          className="min-h-11 rounded border px-3"
          onClick={() => exportFile("csv")}
        >
          CSV 내보내기
        </button>
        <button
          className="min-h-11 rounded border px-3"
          onClick={() => exportFile("json")}
        >
          JSON 내보내기
        </button>
        <button
          className="min-h-11 rounded border px-3"
          onClick={() => exportFile("txt")}
        >
          파일명 TXT 내보내기
        </button>
        <button
          className="min-h-11 rounded border px-3"
          onClick={() => void copyNames()}
        >
          편집 도구용 이름 복사
        </button>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={withoutExtension}
            onChange={(e) => setWithoutExtension(e.target.checked)}
          />
          이름 목록에서 확장자 제외
        </label>
        <p className="w-full text-xs text-zinc-500">
          현재 필터에 맞는 모든 결과를 내보냅니다.
        </p>
        <p role="status">{message}</p>
        {copiedNames && (
          <textarea
            aria-label="직접 복사할 파일명 목록"
            readOnly
            value={copiedNames}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded border bg-transparent p-2"
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button
          className="min-h-11 underline"
          onClick={() => void media.refetch()}
          disabled={media.isFetching}
        >
          현재 페이지 Drive 상태 확인
        </button>
        {media.data && (
          <time>
            파일 확인: {new Date(media.data.checkedAt).toLocaleString("ko-KR")}
          </time>
        )}
        <button
          className="min-h-11 underline"
          onClick={() => setComparison((value) => !value)}
        >
          {comparison ? "개인별 비교 닫기" : "개인별 선택 비교"}
        </button>
        {canDownload && (
          <>
            <button
              className="min-h-11 underline"
              disabled={!media.data}
              onClick={() =>
                setSelected(
                  new Set(
                    visible
                      .slice(0, 10)
                      .filter((item) => available.get(item.driveFileId)?.image)
                      .map((item) => item.driveFileId),
                  ),
                )
              }
            >
              이 페이지 상위 10개 선택
            </button>
            <button
              className="min-h-11 rounded bg-blue-600 px-3 text-white disabled:opacity-50"
              disabled={!selectedImages.length}
              onClick={() => setDownload(true)}
            >
              선택 {selectedImages.length}개 다운로드
            </button>
          </>
        )}
      </div>
      {media.isError && (
        <p role="alert" className="text-sm text-red-600">
          미리보기 상태를 확인하지 못했습니다. 평가 기록은 유지됩니다.
        </p>
      )}
      {comparison && (
        <div className="overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <caption className="pb-2 text-left">
              현재 페이지의 평가자별 선택
            </caption>
            <thead>
              <tr>
                <th className="border p-2">파일</th>
                {participants.map((person) => (
                  <th className="border p-2" key={person.codeId}>
                    {person.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <tr key={item.driveFileId}>
                  <th className="border p-2">{item.fileName}</th>
                  {participants.map((person) => {
                    const vote = item.votes.find(
                      (v) => v.codeId === person.codeId,
                    );
                    return (
                      <td className="border p-2" key={person.codeId}>
                        {vote
                          ? `${vote.liked ? "♥ " : ""}${vote.rating ? `★${vote.rating}` : ""}`
                          : "미평가"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!aggregates.length && (
        <p className="rounded-xl border border-dashed p-10 text-center text-zinc-500">
          {grouped.length
            ? "조건에 맞는 결과가 없습니다."
            : "아직 평가가 없습니다."}
        </p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((item) => {
          const file = available.get(item.driveFileId),
            image = file?.image;
          return (
            <li
              key={item.driveFileId}
              className="rounded-xl border bg-white p-4 dark:bg-zinc-900"
            >
              {image && (
                <button
                  className="mb-3 h-40 w-full overflow-hidden rounded bg-zinc-100"
                  aria-label={`${item.fileName} 결과 크게 보기`}
                  onClick={() => setPreview(image)}
                >
                  <ImagePreview
                    src={image.thumbnailUrl}
                    fallbackSrc={image.fullUrl}
                    alt=""
                    lazy
                    className="h-full w-full object-cover"
                  />
                </button>
              )}
              <h3 className="truncate font-medium" title={item.fileName}>
                {item.fileName}
              </h3>
              {file?.status === "renamed" && (
                <p className="text-xs text-amber-700">
                  현재 이름: {image?.name}
                </p>
              )}
              {file && !image && (
                <p className="text-xs text-amber-700">
                  {file.status === "missing_or_moved"
                    ? "삭제 또는 현재 폴더 밖으로 이동됨"
                    : file.status === "forbidden"
                      ? "Drive 읽기 권한 확인 필요"
                      : "일시적으로 파일 상태 확인 실패"}
                </p>
              )}
              <div className="my-3 flex gap-3 text-sm">
                <span>
                  ♡ <strong>{item.totalLikes}</strong>
                </span>
                <span>
                  ★ <strong>{item.averageRating?.toFixed(2) ?? "-"}</strong>
                </span>
                <span>({item.votes.length}명 평가)</span>
              </div>
              <RatingDistributionBars distribution={item.ratingDistribution} />
              {canDownload && (
                <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
                  <input
                    aria-label={`${item.fileName} 결과 선택`}
                    type="checkbox"
                    disabled={!image}
                    checked={selected.has(item.driveFileId)}
                    onChange={(e) =>
                      setSelected((old) => {
                        const next = new Set(old);
                        if (e.target.checked) next.add(item.driveFileId);
                        else next.delete(item.driveFileId);
                        return next;
                      })
                    }
                  />
                  다운로드 대상
                </label>
              )}
              <details className="mt-3">
                <summary className="min-h-11 cursor-pointer py-3 text-xs">
                  평가자별 보기
                </summary>
                <ul className="space-y-2 text-xs">
                  {item.votes.map((vote) => (
                    <li
                      key={vote.codeId}
                      className="flex justify-between gap-2"
                    >
                      <span>{vote.voter}</span>
                      <span>
                        {vote.liked ? "♡ " : ""}
                        {vote.rating ? `★${vote.rating}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
      {aggregates.length > 24 && (
        <nav
          aria-label="결과 페이지"
          className="flex items-center justify-center gap-4"
        >
          <button
            className="min-h-11 px-3"
            disabled={currentPage === 0}
            onClick={() => {
              setPage(currentPage - 1);
              setSelected(new Set());
            }}
          >
            이전
          </button>
          <span>
            {currentPage + 1} / {Math.ceil(aggregates.length / 24)}
          </span>
          <button
            className="min-h-11 px-3"
            disabled={(currentPage + 1) * 24 >= aggregates.length}
            onClick={() => {
              setPage(currentPage + 1);
              setSelected(new Set());
            }}
          >
            다음
          </button>
        </nav>
      )}
      {download && (
        <DownloadDialog
          selectedIds={selectedImages.map((image) => image.id)}
          images={selectedImages}
          rawEndpointBase={`/api/projects/${projectId}/files`}
          onClose={() => setDownload(false)}
        />
      )}
      {preview && (
        <CompareDialog
          images={[preview]}
          onClose={closePreview}
          allowOriginal={canDownload}
          rawEndpointBase={`/api/projects/${projectId}/files`}
        />
      )}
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
    distribution[5],
  );
  return (
    <div className="flex flex-col gap-0.5">
      {([5, 4, 3, 2, 1] as const).map((star) => {
        const count = distribution[star];
        const pct = (count / max) * 100;
        return (
          <div key={star} className="flex items-center gap-1.5 text-xs">
            <span className="w-4 shrink-0 text-yellow-600 dark:text-yellow-400">
              ★{star}
            </span>
            <div className="h-2 flex-1 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
              <div
                className="h-full bg-yellow-400"
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
            </div>
            <span className="w-5 shrink-0 text-right text-zinc-500">
              {count}
            </span>
          </div>
        );
      })}
    </div>
  );
}
