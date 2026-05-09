import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { getProjectBySlug } from "@/lib/projects";
import { verifyGuestCookie } from "@/lib/guest-session";
import { GalleryView } from "@/components/gallery/GalleryView";
import { CodeEntryForm } from "./_components/CodeEntryForm";
import { LoginRecommendModal } from "./_components/LoginRecommendModal";

interface SlugPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ code?: string }>;
}

export default async function SlugPage({ params, searchParams }: SlugPageProps) {
  const { slug } = await params;
  const { code: urlCode } = await searchParams;

  const project = await getProjectBySlug(slug);
  if (!project) {
    notFound();
  }

  // 인증 상태 확인
  const session = await auth();
  const isOwner = session?.user?.id === project.userId;

  // 게스트 쿠키 확인
  const guest = await verifyGuestCookie(project.id);
  const hasAccess = isOwner || !!guest;

  return (
    <main className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950">
      {/* 헤더 */}
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-5xl items-center px-4 py-3">
          <h1 className="font-semibold text-zinc-900 dark:text-zinc-50">
            {project.title}
          </h1>
        </div>
      </header>

      {hasAccess ? (
        <>
          {/* 갤러리 */}
          <div className="flex flex-1 flex-col">
            <GalleryView
              listEndpoint={`/api/s/${slug}/files`}
              rawEndpointBase={`/api/s/${slug}/files`}
              queryKey={["slug-files", slug]}
              mode={project.purpose}
              isOwner={isOwner}
              selectionsEndpoint={`/api/s/${slug}/selections`}
            />
          </div>

          {/* 게스트에게 로그인 추천 모달 (owner 는 제외) */}
          {!isOwner && <LoginRecommendModal />}
        </>
      ) : (
        /* 코드 입력 폼 */
        <div className="flex flex-1 flex-col items-center justify-center p-8">
          <div className="w-full max-w-sm">
            <p className="mb-6 text-center text-zinc-500">
              이 갤러리를 보려면 공유 코드가 필요합니다.
            </p>
            <CodeEntryForm
              slug={slug}
              initialCode={urlCode}
            />
          </div>
        </div>
      )}
    </main>
  );
}
