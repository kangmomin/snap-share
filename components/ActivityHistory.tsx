"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
      className="rounded-lg border p-3 text-sm"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="min-h-11 cursor-pointer py-3">변경 이력</summary>
      {open && (
        <>
          <div className="flex items-center gap-3">
            <p className="text-xs text-zinc-500">최근 100건을 표시합니다.</p>
            <button
              className="min-h-11 underline"
              disabled={history.isFetching}
              onClick={() => void history.refetch()}
            >
              이력 새로고침
            </button>
          </div>
          {history.isPending && <p>불러오는 중…</p>}
          {history.isError && <p role="alert">이력을 불러오지 못했습니다.</p>}
          <ol className="max-h-80 space-y-3 overflow-auto">
            {history.data?.map((event) => (
              <li key={event.id} className="border-t pt-2">
                <time className="text-xs text-zinc-500">
                  {new Date(event.createdAt).toLocaleString("ko-KR")}
                </time>
                <p>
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
          {history.data?.length === 0 && <p>아직 기록된 변경이 없습니다.</p>}
        </>
      )}
    </details>
  );
}
