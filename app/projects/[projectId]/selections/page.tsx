import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { listProjectSelections } from "@/lib/selections";
import { SelectionResultsView } from "./_components/SelectionResultsView";

interface SelectionsPageProps {
  params: Promise<{ projectId: string }>;
}

export default async function SelectionsPage({ params }: SelectionsPageProps) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/");
  }

  const { projectId } = await params;
  const project = await getProject(projectId, session.user.id);
  if (!project) {
    notFound();
  }

  const rows = await listProjectSelections(projectId, session.user.id);

  return (
    <main className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link
            href={`/projects/${projectId}`}
            className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
          >
            ← {project.title}
          </Link>
          <h1 className="font-semibold text-zinc-900 dark:text-zinc-50">셀렉 결과</h1>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-8">
        {project.purpose !== "select" ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
            <p className="font-medium">셀렉용 프로젝트가 아닙니다.</p>
            <p className="mt-1 text-sm">
              프로젝트 설정에서 용도를 &quot;셀렉용&quot;으로 변경해야 결과를 수집할 수 있습니다.
            </p>
          </div>
        ) : (
          <SelectionResultsView
            projectId={projectId}
            initialRows={rows.map((r) => ({
              ...r,
              updatedAt: r.updatedAt.toISOString(),
            }))}
          />
        )}
      </div>
    </main>
  );
}
