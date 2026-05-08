import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { getProject } from "@/lib/projects";
import { listCodes } from "@/lib/share-codes";
import { ProjectEditSection } from "./_components/ProjectEditSection";
import { ShareCodesSection } from "./_components/ShareCodesSection";
import { GalleryView } from "@/components/gallery/GalleryView";

interface ProjectDetailPageProps {
  params: Promise<{ projectId: string }>;
}

export default async function ProjectDetailPage({ params }: ProjectDetailPageProps) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/");
  }

  const { projectId } = await params;
  const project = await getProject(projectId, session.user.id);
  if (!project) {
    notFound();
  }

  const codes = await listCodes(projectId, session.user.id);

  return (
    <main className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      {/* 헤더 */}
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link href="/dashboard" className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200">
            ← 대시보드
          </Link>
          <h1 className="font-semibold text-zinc-900 dark:text-zinc-50 truncate max-w-xs">
            {project.title}
          </h1>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-8 flex flex-col gap-8">
        {/* 1. 편집 섹션 */}
        <ProjectEditSection project={project} />

        {/* 2. 공유 코드 관리 */}
        <ShareCodesSection
          project={project}
          initialCodes={codes}
        />

        {/* 3. 갤러리 미리보기 */}
        <section className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 overflow-hidden">
          <div className="border-b border-zinc-200 px-5 py-3 dark:border-zinc-800">
            <h2 className="font-semibold text-zinc-900 dark:text-zinc-50">갤러리 미리보기</h2>
          </div>
          <div className="h-[500px] flex flex-col">
            <GalleryView
              listEndpoint={`/api/projects/${projectId}/files`}
              rawEndpointBase={`/api/projects/${projectId}/files`}
              queryKey={["project-files", projectId]}
            />
          </div>
        </section>
      </div>
    </main>
  );
}
