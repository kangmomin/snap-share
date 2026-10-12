"use client";

import {
  Download,
  FileJson,
  HardDrive,
  Link2,
  LogOut,
  MonitorSmartphone,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { useRequireAuth } from "@/lib/api/use-require-auth";
import { saveBlob } from "@/lib/download";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ErrorScreen } from "@/components/ErrorScreen";
import { AppHeader } from "@/components/AppHeader";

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
    <div className="min-h-screen bg-background">
      <AppHeader
        back={{ href: "/dashboard", label: "대시보드" }}
        width="max-w-3xl"
      />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-brand-500 to-violet-500 text-xl font-semibold text-white shadow-sm shadow-brand-600/30"
          >
            {(user.name || user.email).slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              계정 관리
            </h1>
            <p className="muted truncate">{user.email}</p>
          </div>
        </div>
        {action.isError && (
          <p role="alert" className="alert alert-error">
            {action.error.message}
          </p>
        )}
        <section className="card space-y-4 p-5 sm:p-6">
          <SectionHeader icon={<HardDrive className="size-5" />}>
            비공개 Google Drive 연결
          </SectionHeader>
          <p className="muted">
            별도 Google 동의로 파일 읽기 권한을 연결합니다. 등록한 프로젝트
            폴더와 하위 미디어만 수신자에게 공유하며 파일을 수정하거나
            업로드하지 않습니다. 연결을 해제하면 비공개 프로젝트 조회도
            중지됩니다.
          </p>
          {drive.isError ? (
            <button className="link" onClick={() => void drive.refetch()}>
              연결 상태 다시 확인
            </button>
          ) : (
            <p className="flex items-center gap-2 text-sm font-medium text-zinc-800 dark:text-zinc-200">
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${
                  drive.data?.connected
                    ? "bg-emerald-500"
                    : "bg-zinc-300 dark:bg-zinc-600"
                }`}
              />
              <span>
                {drive.isPending
                  ? "확인 중…"
                  : drive.data.connected
                    ? "연결됨"
                    : "연결되지 않음"}
              </span>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <a
              className="btn btn-primary"
              href="/api/auth/google/start?drive=1&redirect=%2Faccount"
            >
              <Link2 className="size-4" />
              Google에서 읽기 권한 연결
            </a>
            {drive.data?.connected && (
              <button
                className="btn btn-danger-ghost"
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
          </div>
          <p className="field-hint">
            앱 연결 해제는 저장한 토큰을 삭제합니다. Google 계정의 앱 권한도
            제거하려면 Google 계정의 연결된 앱 설정에서 관리하세요.
          </p>
        </section>
        <section className="card space-y-4 p-5 sm:p-6">
          <SectionHeader icon={<MonitorSmartphone className="size-5" />}>
            로그인한 기기
          </SectionHeader>
          <p className="field-hint">
            브라우저 정보와 최근 활동 시각으로 기기를 구분합니다.
          </p>
          {sessions.isError && (
            <button className="link" onClick={() => void sessions.refetch()}>
              기기 목록 다시 불러오기
            </button>
          )}
          <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {sessions.data?.map((session) => (
              <li
                key={session.id}
                className="flex items-center justify-between gap-3 py-3 pr-2 pl-4 text-sm"
              >
                <div className="min-w-0">
                  <strong className="flex items-center gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                    {session.current ? "현재 기기" : "다른 기기"}
                    {session.current && (
                      <span
                        aria-hidden="true"
                        className="size-1.5 rounded-full bg-emerald-500"
                      />
                    )}
                  </strong>
                  <p className="mt-0.5 break-all text-xs text-zinc-500 dark:text-zinc-400">
                    {session.device || "브라우저 정보 없음"}
                  </p>
                  <time className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                    {new Date(session.lastSeenAt).toLocaleString("ko-KR")}
                  </time>
                </div>
                <button
                  disabled={action.isPending}
                  className="btn btn-secondary shrink-0 px-3"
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
            className="btn btn-danger-ghost -ml-2 px-3"
            disabled={action.isPending}
            onClick={() => {
              if (
                window.confirm(
                  "현재 기기를 포함한 모든 기기에서 로그아웃할까요?",
                )
              )
                action.mutate({ kind: "session", id: "all" });
            }}
          >
            <LogOut className="size-4" />
            모든 기기 로그아웃
          </button>
        </section>
        <section className="card space-y-4 p-5 sm:p-6">
          <SectionHeader icon={<FileJson className="size-5" />}>
            내 데이터
          </SectionHeader>
          <p className="muted">
            계정·소유 프로젝트·평가·변경 기록을 JSON으로 내보냅니다. 로그인
            토큰과 공유 코드 원문은 포함하지 않습니다.
          </p>
          <button
            className="btn btn-secondary"
            disabled={action.isPending}
            onClick={() => action.mutate({ kind: "export" })}
          >
            <Download className="size-4" />
            계정 데이터 내보내기
          </button>
        </section>
        <section className="card space-y-4 border-red-200 p-5 sm:p-6 dark:border-red-900/60">
          <SectionHeader danger icon={<TriangleAlert className="size-5" />}>
            회원 탈퇴
          </SectionHeader>
          <p className="text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
            소유 프로젝트·공유 코드·평가·연결 토큰·세션이 삭제되며 복구할 수
            없습니다. 다른 소유자의 프로젝트에서는 내 구성원 권한만 제거됩니다.
          </p>
          <label className="field-label block">
            탈퇴하려면 DELETE 입력
            <input
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              autoComplete="off"
              className="input mt-1.5 w-full font-mono"
            />
          </label>
          <button
            disabled={confirmation !== "DELETE" || action.isPending}
            className="btn btn-danger"
            onClick={() => action.mutate({ kind: "delete" })}
          >
            계정 영구 삭제
          </button>
        </section>
      </main>
    </div>
  );
}

function SectionHeader({
  icon,
  danger = false,
  children,
}: {
  icon: React.ReactNode;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
          danger
            ? "bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400"
            : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
        }`}
      >
        {icon}
      </span>
      <h2 className="section-title">{children}</h2>
    </div>
  );
}
