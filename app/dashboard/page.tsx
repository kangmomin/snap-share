import Image from "next/image";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth, signOut } from "@/lib/auth";
import { listProjects } from "@/lib/projects";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/");
  }

  const projects = await listProjects(session.user.id);

  return (
    <main className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      {/* 헤더 */}
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link href="/dashboard" aria-label="snap-share 대시보드">
            <Image
              src="/logo-wordmark.svg"
              alt="snap-share"
              width={140}
              height={32}
              priority
            />
          </Link>
          <div className="flex items-center gap-4">
            <span className="text-sm text-zinc-500">
              {session.user.name ?? session.user.email}
            </span>
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/" });
              }}
            >
              <button
                type="submit"
                className="text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                로그아웃
              </button>
            </form>
          </div>
        </div>
      </header>

      {/* 본문 */}
      <div className="mx-auto max-w-5xl px-4 py-8">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            내 프로젝트
          </h1>
          <Link
            href="/projects/new"
            className="rounded-full bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            <span aria-hidden="true">+</span> 새 프로젝트
          </Link>
        </div>

        {projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-zinc-300 py-16 text-center dark:border-zinc-700">
            <p className="text-zinc-500">아직 프로젝트가 없습니다</p>
            <Link
              href="/projects/new"
              className="rounded-full bg-blue-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
            >
              첫 프로젝트 만들기
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <Link
                key={project.id}
                href={`/projects/${project.id}`}
                className="group rounded-xl border border-zinc-200 bg-white p-5 transition-shadow hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900"
              >
                <h2 className="mb-1 font-semibold text-zinc-900 group-hover:text-blue-600 dark:text-zinc-50 dark:group-hover:text-blue-400 truncate">
                  {project.title}
                </h2>
                <p className="mb-3 text-xs text-zinc-400 font-mono truncate">
                  {project.folderId.slice(0, 20)}…
                </p>
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span className={`rounded-full px-2 py-0.5 ${
                    project.shareMode === "public"
                      ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                      : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                  }`}>
                    {project.shareMode === "public" ? "공개" : "토큰"}
                  </span>
                  <time dateTime={project.updatedAt.toISOString()}>
                    {new Date(project.updatedAt).toLocaleDateString("ko-KR")}
                  </time>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      <footer className="mx-auto flex max-w-5xl gap-4 px-4 pb-8 pt-4 text-sm text-zinc-600 dark:text-zinc-400">
        <Link
          href="/policy#privacy"
          className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          개인정보처리방침
        </Link>
        <span aria-hidden="true" className="text-zinc-400 dark:text-zinc-600">
          ·
        </span>
        <Link
          href="/policy#terms"
          className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          이용약관
        </Link>
      </footer>
    </main>
  );
}
