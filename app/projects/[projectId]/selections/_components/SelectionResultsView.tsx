"use client";

import { useMemo, useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import {
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Download,
  ListChecks,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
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
      <div className="card flex flex-col gap-4 p-4 sm:p-5">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          평가된 이미지{" "}
          <strong className="font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
            {grouped.length}
          </strong>
          개 · 평가자{" "}
          <strong className="font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
            {voterCount}
          </strong>
          명 · 필터 결과 {aggregates.length}개
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1.5">
            <span className="field-label">정렬</span>
            <select
              id="sort-key"
              value={sortKey}
              onChange={(e) => {
                setSortKey(e.target.value as SortKey);
                setPage(0);
                setSelected(new Set());
              }}
              className="input w-full"
            >
              <option value="name">이름순</option>
              <option value="likes">좋아요순</option>
              <option value="average">평균 별점순</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">평가자</span>
            <select
              aria-label="결과 평가자 필터"
              value={codeFilter}
              onChange={(e) => {
                setCodeFilter(e.target.value);
                setPage(0);
              }}
              className="input w-full"
            >
              <option value="">모든 평가자</option>
              {participants.map((person) => (
                <option key={person.codeId} value={person.codeId}>
                  {person.label} ({person.codeId.slice(0, 8)})
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">별점</span>
            <select
              aria-label="결과 최소 별점"
              value={minimum}
              onChange={(e) => {
                setMinimum(Number(e.target.value));
                setPage(0);
              }}
              className="input w-full"
            >
              <option value={0}>제한 없음</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}점 이상
                </option>
              ))}
            </select>
          </label>
          <label className="choice items-center self-end py-2.5 text-sm font-medium text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              className="size-4 shrink-0"
              checked={unanimous}
              onChange={(e) => {
                setUnanimous(e.target.checked);
                setPage(0);
              }}
            />
            모두 좋아요
          </label>
        </div>
        <p className="field-hint">
          전체 동의는 회수되지 않은 {eligible.length}개 코드 기준이며 미평가자도
          포함합니다. 동점은 파일명, 파일 ID 순으로 정렬합니다.
        </p>
      </div>
      <div className="card flex flex-wrap items-center gap-2 p-4 text-sm sm:p-5">
        <button
          className="btn btn-secondary"
          onClick={() => exportFile("csv")}
        >
          <Download className="size-4" />
          CSV 내보내기
        </button>
        <button
          className="btn btn-secondary"
          onClick={() => exportFile("json")}
        >
          <Download className="size-4" />
          JSON 내보내기
        </button>
        <button
          className="btn btn-secondary"
          onClick={() => exportFile("txt")}
        >
          <Download className="size-4" />
          파일명 TXT 내보내기
        </button>
        <button
          className="btn btn-secondary"
          onClick={() => void copyNames()}
        >
          <Copy className="size-4" />
          편집 도구용 이름 복사
        </button>
        <label className="flex min-h-11 items-center gap-2 px-1 text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            className="size-4 shrink-0"
            checked={withoutExtension}
            onChange={(e) => setWithoutExtension(e.target.checked)}
          />
          이름 목록에서 확장자 제외
        </label>
        <p className="field-hint w-full">
          현재 필터에 맞는 모든 결과를 내보냅니다.
        </p>
        <p role="status" className="text-sm text-zinc-700 dark:text-zinc-300">
          {message}
        </p>
        {copiedNames && (
          <textarea
            aria-label="직접 복사할 파일명 목록"
            readOnly
            value={copiedNames}
            onFocus={(e) => e.currentTarget.select()}
            className="input w-full py-2.5"
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <button
          className="link"
          onClick={() => void media.refetch()}
          disabled={media.isFetching}
        >
          <RefreshCw
            className={`size-4 ${media.isFetching ? "animate-spin" : ""}`}
          />
          현재 페이지 Drive 상태 확인
        </button>
        {media.data && (
          <time className="text-zinc-500 tabular-nums dark:text-zinc-400">
            파일 확인: {new Date(media.data.checkedAt).toLocaleString("ko-KR")}
          </time>
        )}
        <button
          className="link"
          onClick={() => setComparison((value) => !value)}
        >
          <Columns3 className="size-4" />
          {comparison ? "개인별 비교 닫기" : "개인별 선택 비교"}
        </button>
        {canDownload && (
          <>
            <button
              className="link"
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
              <ListChecks className="size-4" />
              이 페이지 상위 10개 선택
            </button>
            <button
              className="btn btn-primary sm:ml-auto"
              disabled={!selectedImages.length}
              onClick={() => setDownload(true)}
            >
              <Download className="size-4" />
              선택 {selectedImages.length}개 다운로드
            </button>
          </>
        )}
      </div>
      {media.isError && (
        <p role="alert" className="alert alert-error">
          미리보기 상태를 확인하지 못했습니다. 평가 기록은 유지됩니다.
        </p>
      )}
      {comparison && (
        <div className="card overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <caption className="px-4 pt-4 pb-2 text-left text-sm font-medium text-zinc-900 dark:text-zinc-50">
              현재 페이지의 평가자별 선택
            </caption>
            <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
              <tr>
                <th className="border-y px-4 py-2.5 font-medium">파일</th>
                {participants.map((person) => (
                  <th
                    className="border-y px-4 py-2.5 font-medium whitespace-nowrap"
                    key={person.codeId}
                  >
                    {person.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {visible.map((item) => (
                <tr key={item.driveFileId}>
                  <th className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">
                    {item.fileName}
                  </th>
                  {participants.map((person) => {
                    const vote = item.votes.find(
                      (v) => v.codeId === person.codeId,
                    );
                    return (
                      <td
                        className={`px-4 py-2.5 whitespace-nowrap tabular-nums ${vote ? "text-zinc-800 dark:text-zinc-200" : "text-zinc-400 dark:text-zinc-500"}`}
                        key={person.codeId}
                      >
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
        <p className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
          {grouped.length
            ? "조건에 맞는 결과가 없습니다."
            : "아직 평가가 없습니다."}
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((item) => {
          const file = available.get(item.driveFileId),
            image = file?.image;
          return (
            <li key={item.driveFileId} className="card flex flex-col p-4">
              {image && (
                <button
                  className="group mb-3 aspect-[4/3] w-full overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800"
                  aria-label={`${item.fileName} 결과 크게 보기`}
                  onClick={() => setPreview(image)}
                >
                  <ImagePreview
                    src={image.thumbnailUrl}
                    fallbackSrc={image.fullUrl}
                    alt=""
                    lazy
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </button>
              )}
              <h3
                className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-50"
                title={item.fileName}
              >
                {item.fileName}
              </h3>
              {file?.status === "renamed" && (
                <p className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
                  <TriangleAlert className="mt-px size-3.5 shrink-0" />
                  현재 이름: {image?.name}
                </p>
              )}
              {file && !image && (
                <p className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
                  <TriangleAlert className="mt-px size-3.5 shrink-0" />
                  {file.status === "missing_or_moved"
                    ? "삭제 또는 현재 폴더 밖으로 이동됨"
                    : file.status === "forbidden"
                      ? "Drive 읽기 권한 확인 필요"
                      : "일시적으로 파일 상태 확인 실패"}
                </p>
              )}
              <div className="my-3 flex flex-wrap gap-1.5">
                <span className="badge badge-brand">
                  ♡ <strong className="font-semibold">{item.totalLikes}</strong>
                </span>
                <span className="badge badge-warning">
                  ★{" "}
                  <strong className="font-semibold">
                    {item.averageRating?.toFixed(2) ?? "-"}
                  </strong>
                </span>
                <span className="badge badge-neutral">
                  ({item.votes.length}명 평가)
                </span>
              </div>
              <RatingDistributionBars distribution={item.ratingDistribution} />
              {canDownload && (
                <label className="choice mt-3 items-center py-2 text-sm has-disabled:opacity-60">
                  <input
                    aria-label={`${item.fileName} 결과 선택`}
                    type="checkbox"
                    className="size-4 shrink-0"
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
              <details className="disclosure mt-2 border-t border-zinc-100 dark:border-zinc-800">
                <summary className="text-xs text-zinc-600 dark:text-zinc-400">
                  평가자별 보기
                </summary>
                <ul className="space-y-2 pb-2 text-xs">
                  {item.votes.map((vote) => (
                    <li
                      key={vote.codeId}
                      className="flex justify-between gap-2"
                    >
                      <span className="truncate text-zinc-700 dark:text-zinc-300">
                        {vote.voter}
                      </span>
                      <span className="shrink-0 text-zinc-500 tabular-nums dark:text-zinc-400">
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
          className="flex items-center justify-center gap-3"
        >
          <button
            className="btn btn-secondary"
            disabled={currentPage === 0}
            onClick={() => {
              setPage(currentPage - 1);
              setSelected(new Set());
            }}
          >
            <ChevronLeft className="size-4" />
            이전
          </button>
          <span className="min-w-16 text-center text-sm text-zinc-600 tabular-nums dark:text-zinc-400">
            {currentPage + 1} / {Math.ceil(aggregates.length / 24)}
          </span>
          <button
            className="btn btn-secondary"
            disabled={(currentPage + 1) * 24 >= aggregates.length}
            onClick={() => {
              setPage(currentPage + 1);
              setSelected(new Set());
            }}
          >
            다음
            <ChevronRight className="size-4" />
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
            <span className="w-6 shrink-0 whitespace-nowrap text-amber-600 tabular-nums dark:text-amber-400">
              ★{star}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-amber-400"
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
            </div>
            <span className="w-5 shrink-0 text-right text-zinc-500 tabular-nums dark:text-zinc-400">
              {count}
            </span>
          </div>
        );
      })}
    </div>
  );
}
