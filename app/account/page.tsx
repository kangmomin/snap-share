"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { useRequireAuth } from "@/lib/api/use-require-auth";
import { saveBlob } from "@/lib/download";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ErrorScreen } from "@/components/ErrorScreen";

interface Session {
  id: string;
  device: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}
export default function AccountPage() {
  const { user, isLoading, isError, retry } = useRequireAuth();
  const qc = useQueryClient();
  const [confirmation, setConfirmation] = useState("");
  const sessions = useQuery({
    queryKey: ["account-sessions"],
    queryFn: ({ signal }) =>
      apiFetch<Session[]>("/api/account/sessions", { signal }),
    enabled: !!user,
  });
  const drive = useQuery({
    queryKey: ["account-drive"],
    queryFn: ({ signal }) =>
      apiFetch<{ connected: boolean }>("/api/account/drive", { signal }),
    enabled: !!user,
  });
  const action = useMutation({
    mutationFn: async ({
      kind,
      id,
    }: {
      kind: "session" | "disconnect" | "export" | "delete";
      id?: string;
    }) => {
      if (kind === "export") {
        const data = await apiFetch<unknown>("/api/account/export");
        saveBlob(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
          "snap-share-account.json",
        );
      } else if (kind === "session") {
        await apiFetch(`/api/account/sessions/${id}`, { method: "DELETE" });
        if (
          id === "all" ||
          sessions.data?.find((session) => session.id === id)?.current
        ) {
          qc.clear();
          window.location.href = "/";
        }
      } else if (kind === "disconnect")
        await apiFetch("/api/account/drive", { method: "DELETE" });
      else {
        await apiFetch("/api/account", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmation }),
        });
        qc.clear();
        window.location.href = "/";
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["account-sessions"] });
      void qc.invalidateQueries({ queryKey: ["account-drive"] });
    },
  });
  if (isError)
    return <ErrorScreen message="세션을 확인하지 못했습니다" onRetry={retry} />;
  if (isLoading || !user) return <LoadingScreen />;
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <Link className="underline" href="/dashboard">
        ← 대시보드
      </Link>
      <h1 className="text-2xl font-semibold">계정 관리</h1>
      <p>{user.email}</p>
      {action.isError && (
        <p role="alert" className="text-red-600">
          {action.error.message}
        </p>
      )}
      <section className="space-y-3 rounded-xl border p-5">
        <h2 className="font-semibold">비공개 Google Drive 연결</h2>
        <p className="text-sm text-zinc-500">
          별도 Google 동의로 파일 읽기 권한을 연결합니다. 등록한 프로젝트 폴더와
          하위 미디어만 수신자에게 공유하며 파일을 수정하거나 업로드하지
          않습니다. 연결을 해제하면 비공개 프로젝트 조회도 중지됩니다.
        </p>
        {drive.isError ? (
          <button
            className="min-h-11 underline"
            onClick={() => void drive.refetch()}
          >
            연결 상태 다시 확인
          </button>
        ) : (
          <p>
            {drive.isPending
              ? "확인 중…"
              : drive.data.connected
                ? "연결됨"
                : "연결되지 않음"}
          </p>
        )}
        <a
          className="inline-flex min-h-11 items-center rounded bg-blue-600 px-4 text-white"
          href="/api/auth/google/start?drive=1&redirect=%2Faccount"
        >
          Google에서 읽기 권한 연결
        </a>
        {drive.data?.connected && (
          <button
            className="ml-3 min-h-11 underline"
            disabled={action.isPending}
            onClick={() => {
              if (
                window.confirm(
                  "비공개 프로젝트 접근이 중지됩니다. Drive 연결을 해제할까요?",
                )
              )
                action.mutate({ kind: "disconnect" });
            }}
          >
            연결 해제
          </button>
        )}
        <p className="text-xs text-zinc-500">
          앱 연결 해제는 저장한 토큰을 삭제합니다. Google 계정의 앱 권한도
          제거하려면 Google 계정의 연결된 앱 설정에서 관리하세요.
        </p>
      </section>
      <section className="space-y-3 rounded-xl border p-5">
        <h2 className="font-semibold">로그인한 기기</h2>
        <p className="text-xs text-zinc-500">
          브라우저 정보와 최근 활동 시각으로 기기를 구분합니다.
        </p>
        {sessions.isError && (
          <button
            className="min-h-11 underline"
            onClick={() => void sessions.refetch()}
          >
            기기 목록 다시 불러오기
          </button>
        )}
        <ul className="space-y-3">
          {sessions.data?.map((session) => (
            <li
              key={session.id}
              className="flex items-start justify-between gap-3 border-t pt-3 text-sm"
            >
              <div className="min-w-0">
                <strong>{session.current ? "현재 기기" : "다른 기기"}</strong>
                <p className="break-all text-xs text-zinc-500">
                  {session.device || "브라우저 정보 없음"}
                </p>
                <time>
                  {new Date(session.lastSeenAt).toLocaleString("ko-KR")}
                </time>
              </div>
              <button
                disabled={action.isPending}
                className="min-h-11 shrink-0 px-3 underline"
                onClick={() =>
                  action.mutate({ kind: "session", id: session.id })
                }
              >
                로그아웃
              </button>
            </li>
          ))}
        </ul>
        <button
          className="min-h-11 text-red-600 underline"
          disabled={action.isPending}
          onClick={() => {
            if (
              window.confirm("현재 기기를 포함한 모든 기기에서 로그아웃할까요?")
            )
              action.mutate({ kind: "session", id: "all" });
          }}
        >
          모든 기기 로그아웃
        </button>
      </section>
      <section className="space-y-3 rounded-xl border p-5">
        <h2 className="font-semibold">내 데이터</h2>
        <p className="text-sm text-zinc-500">
          계정·소유 프로젝트·평가·변경 기록을 JSON으로 내보냅니다. 로그인 토큰과
          공유 코드 원문은 포함하지 않습니다.
        </p>
        <button
          className="min-h-11 rounded border px-4"
          disabled={action.isPending}
          onClick={() => action.mutate({ kind: "export" })}
        >
          계정 데이터 내보내기
        </button>
      </section>
      <section className="space-y-3 rounded-xl border border-red-300 p-5">
        <h2 className="font-semibold">회원 탈퇴</h2>
        <p className="text-sm">
          소유 프로젝트·공유 코드·평가·연결 토큰·세션이 삭제되며 복구할 수
          없습니다. 다른 소유자의 프로젝트에서는 내 구성원 권한만 제거됩니다.
        </p>
        <label className="block text-sm">
          탈퇴하려면 DELETE 입력
          <input
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            autoComplete="off"
            className="mt-1 min-h-11 w-full rounded border bg-transparent px-3"
          />
        </label>
        <button
          disabled={confirmation !== "DELETE" || action.isPending}
          className="min-h-11 rounded bg-red-600 px-4 text-white disabled:opacity-40"
          onClick={() => action.mutate({ kind: "delete" })}
        >
          계정 영구 삭제
        </button>
      </section>
    </main>
  );
}
