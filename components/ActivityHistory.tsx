"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api/client";

interface Activity {
  id: number;
  codeId: string | null;
  kind: string;
  detail: { fileName?: string; liked?: boolean; rating?: number | null };
  createdAt: string;
}
const labels: Record<string, string> = {
  selection: "평가 변경",
  submitted: "최종 제출",
  reopened: "평가 재개",
  project_updated: "프로젝트 설정 변경",
};

export function ActivityHistory({
  endpoint,
  identity,
  participants = [],
}: {
  endpoint: string;
  identity?: string;
  participants?: { codeId: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const history = useQuery({
    queryKey: ["activity", endpoint, identity],
    queryFn: ({ signal }) => apiFetch<Activity[]>(endpoint, { signal }),
    enabled: open,
    staleTime: 0,
  });
  return (
    <details
      className="disclosure card px-4 text-sm open:pb-4"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="py-1.5 text-zinc-900 dark:text-zinc-100">
        변경 이력
      </summary>
      {open && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <p className="field-hint">최근 100건을 표시합니다.</p>
            <button
              className="btn btn-ghost -mr-2 px-3"
              disabled={history.isFetching}
              onClick={() => void history.refetch()}
            >
              <RefreshCw
                className={
                  history.isFetching ? "size-4 animate-spin" : "size-4"
                }
              />
              이력 새로고침
            </button>
          </div>
          {history.isPending && <p className="muted py-2">불러오는 중…</p>}
          {history.isError && (
            <p role="alert" className="alert alert-error my-2">
              이력을 불러오지 못했습니다.
            </p>
          )}
          <ol className="max-h-80 overflow-auto">
            {history.data?.map((event) => (
              <li key={event.id} className="border-t py-2.5">
                <time className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {new Date(event.createdAt).toLocaleString("ko-KR")}
                </time>
                <p className="mt-0.5 text-zinc-800 dark:text-zinc-200">
                  {event.codeId &&
                    `${participants.find((p) => p.codeId === event.codeId)?.label ?? `수신자 ${event.codeId.slice(0, 8)}`} · `}
                  {labels[event.kind] ?? event.kind}
                  {event.detail.fileName && ` · ${event.detail.fileName}`}
                  {event.detail.liked !== undefined &&
                    ` · 좋아요 ${event.detail.liked ? "설정" : "해제"}`}
                  {"rating" in event.detail &&
                    ` · 별점 ${event.detail.rating ?? "해제"}`}
                </p>
              </li>
            ))}
          </ol>
          {history.data?.length === 0 && (
            <p className="muted py-2">아직 기록된 변경이 없습니다.</p>
          )}
        </>
      )}
    </details>
  );
}
