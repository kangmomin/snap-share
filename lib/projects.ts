import { getDb } from "@/lib/db/client";
import { projects } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { extractFolderId } from "@/lib/folderId";
import { generateUniqueId } from "@/lib/unique-id";
import { listImages } from "@/lib/drive";
import { mapDriveError } from "@/lib/drive-error";

/**
 * createProject 사전 검증 단계에서 Drive 접근 실패 시 throw.
 * statusCode + userMessage 를 보존해 API route 가 그대로 응답에 사용할 수 있다.
 */
export class ProjectValidationError extends Error {
  constructor(public statusCode: number, public userMessage: string) {
    super(userMessage);
    this.name = "ProjectValidationError";
  }
}

async function slugExists(candidate: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.slug, candidate))
    .limit(1);
  return rows.length > 0;
}

export function listProjects(userId: string) {
  return getDb()
    .select()
    .from(projects)
    .where(eq(projects.userId, userId))
    .orderBy(projects.updatedAt);
}

export async function getProject(projectId: string, ownerUserId: string) {
  const [project] = await getDb()
    .select()
    .from(projects)
    .where(
      and(eq(projects.id, projectId), eq(projects.userId, ownerUserId))
    )
    .limit(1);
  return project ?? null;
}

export async function getProjectBySlug(slug: string) {
  const [project] = await getDb()
    .select()
    .from(projects)
    .where(eq(projects.slug, slug))
    .limit(1);
  return project ?? null;
}

export interface CreateProjectInput {
  userId: string;
  title: string;
  /** Drive 폴더 URL (필수) — '링크가 있는 모든 사용자' 공유 폴더여야 한다. */
  folderUrl: string;
  /** 신규 프로젝트는 항상 'public'. 인터페이스 호환을 위해 옵션으로 둠. */
  shareMode?: "public";
  purpose?: "download" | "select";
}

/**
 * 폴더가 GOOGLE_API_KEY 로 접근 가능한지(= '링크가 있는 모든 사용자' 공유)
 * 사전 확인한다. 실패 시 ProjectValidationError 를 throw.
 *
 * 본 앱은 더 이상 사용자 OAuth Drive 토큰으로 폴더에 접근하지 않으며,
 * 모든 프로젝트는 공개 폴더(public) 모드만 지원한다.
 */
async function verifyDriveAccess(folderId: string): Promise<void> {
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new ProjectValidationError(
      500,
      "서버에 GOOGLE_API_KEY 가 설정되지 않았습니다. 관리자에게 문의해주세요."
    );
  }

  try {
    await listImages({ apiKey }, folderId, 1);
  } catch (err) {
    if (err instanceof ProjectValidationError) throw err;

    const { status } = mapDriveError(err);
    if (status === 403) {
      throw new ProjectValidationError(
        403,
        "폴더에 접근할 수 없습니다. Drive 에서 폴더를 '링크가 있는 모든 사용자' 로 공유했는지 확인해주세요."
      );
    }
    if (status === 404) {
      throw new ProjectValidationError(
        404,
        "폴더를 찾을 수 없습니다. URL 을 다시 확인해주세요."
      );
    }
    throw new ProjectValidationError(500, "Drive API 호출에 실패했습니다.");
  }
}

export async function createProject(input: CreateProjectInput) {
  const { userId, title, folderUrl, purpose = "download" } = input;

  const folderId = extractFolderId(folderUrl);
  if (!folderId) {
    throw new ProjectValidationError(
      400,
      "올바른 Google Drive 폴더 URL 을 입력해 주세요."
    );
  }

  await verifyDriveAccess(folderId);

  const slug = await generateUniqueId(12, slugExists, "slug");

  const [created] = await getDb()
    .insert(projects)
    .values({
      userId,
      title,
      folderId,
      shareMode: "public",
      purpose,
      slug,
    })
    .returning();

  return created;
}

export interface UpdateProjectInput {
  title?: string;
  shareMode?: "public";
  purpose?: "download" | "select";
  /** 폴더 URL 재입력 — '링크가 있는 모든 사용자' 공유 폴더여야 한다. */
  folderUrl?: string;
}

export async function updateProject(
  projectId: string,
  ownerUserId: string,
  input: UpdateProjectInput
) {
  const project = await getProject(projectId, ownerUserId);
  if (!project) return null;

  const { folderUrl, ...rest } = input;
  const patch: Record<string, unknown> = { ...rest, updatedAt: new Date() };

  // 폴더 URL 이 새로 들어왔다면 파싱 + 접근성 검증 후 folderId 컬럼 업데이트
  if (folderUrl !== undefined) {
    const folderId = extractFolderId(folderUrl);
    if (!folderId) {
      throw new ProjectValidationError(
        400,
        "올바른 Google Drive 폴더 URL 을 입력해 주세요."
      );
    }
    await verifyDriveAccess(folderId);
    patch.folderId = folderId;
  }

  const [updated] = await getDb()
    .update(projects)
    .set(patch)
    .where(
      and(eq(projects.id, projectId), eq(projects.userId, ownerUserId))
    )
    .returning();

  return updated ?? null;
}

export async function deleteProject(projectId: string, ownerUserId: string) {
  const project = await getProject(projectId, ownerUserId);
  if (!project) return false;

  await getDb()
    .delete(projects)
    .where(
      and(eq(projects.id, projectId), eq(projects.userId, ownerUserId))
    );

  return true;
}
