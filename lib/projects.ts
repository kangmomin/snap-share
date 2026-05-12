import { getDb } from "@/lib/db/client";
import { projects } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { extractFolderId } from "@/lib/folderId";
import { generateUniqueId } from "@/lib/unique-id";
import { listImages } from "@/lib/drive";
import { getOwnerAccessToken, OwnerTokenRevokedError } from "@/lib/owner-token";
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
  /** Picker 가 반환한 folderId (우선). */
  folderId?: string;
  /** 레거시 호환: URL 입력 시 extractFolderId 로 파싱. */
  folderUrl?: string;
  shareMode?: "token" | "public";
  purpose?: "download" | "select";
}

/**
 * INSERT 직전에 실제 Drive 접근 가능 여부를 확인한다.
 * 갤러리 진입 시점이 아닌 생성 시점에 권한/존재 에러를 사용자에게 노출하기 위함.
 *
 * 실패 시 ProjectValidationError 를 throw — 호출부에서 statusCode/userMessage 그대로 응답.
 */
async function verifyDriveAccess(
  shareMode: "token" | "public",
  userId: string,
  folderId: string
): Promise<void> {
  try {
    if (shareMode === "public") {
      const apiKey = process.env.GOOGLE_API_KEY;
      if (!apiKey) {
        throw new ProjectValidationError(
          400,
          "공개 모드는 현재 비활성화되어 있습니다. token 모드로 다시 시도해주세요."
        );
      }
      await listImages({ apiKey }, folderId, 1);
      return;
    }

    // token 모드 — 소유자 access token 으로 조회
    const accessToken = await getOwnerAccessToken(userId);
    await listImages({ accessToken }, folderId, 1);
  } catch (err) {
    if (err instanceof ProjectValidationError) throw err;

    if (err instanceof OwnerTokenRevokedError) {
      throw new ProjectValidationError(
        401,
        "Google 계정 인증이 만료되었습니다. 다시 로그인해주세요."
      );
    }

    // GaxiosError → status code 매핑 후 사용자 메시지로 변환
    const { status } = mapDriveError(err);
    if (status === 401) {
      throw new ProjectValidationError(
        401,
        "Google 계정 인증이 만료되었습니다. 다시 로그인해주세요."
      );
    }
    if (status === 403) {
      throw new ProjectValidationError(
        403,
        "이 폴더에 접근 권한이 없습니다. token 모드는 본인 드라이브의 폴더만, public 모드는 '링크가 있는 모든 사용자' 권한 폴더만 가능합니다."
      );
    }
    if (status === 404) {
      throw new ProjectValidationError(
        404,
        "폴더를 찾을 수 없습니다. URL을 다시 확인해주세요."
      );
    }
    throw new ProjectValidationError(500, "Drive API 호출에 실패했습니다.");
  }
}

export async function createProject(input: CreateProjectInput) {
  const {
    userId,
    title,
    folderId: explicitFolderId,
    folderUrl,
    shareMode = "token",
    purpose = "download",
  } = input;

  // Picker 가 보낸 folderId 가 있으면 우선 사용, 없으면 URL 에서 파싱
  const folderId = explicitFolderId ?? (folderUrl ? extractFolderId(folderUrl) : null);
  if (!folderId) {
    throw new ProjectValidationError(
      400,
      "Google Drive 폴더를 선택해 주세요."
    );
  }

  // INSERT 전 Drive 접근 사전 검증 — 잘못된 폴더로 프로젝트 row 가 만들어지는 것 방지
  await verifyDriveAccess(shareMode, userId, folderId);

  const slug = await generateUniqueId(12, slugExists, "slug");

  const [created] = await getDb()
    .insert(projects)
    .values({
      userId,
      title,
      folderId,
      shareMode,
      purpose,
      slug,
    })
    .returning();

  return created;
}

export interface UpdateProjectInput {
  title?: string;
  shareMode?: "token" | "public";
  purpose?: "download" | "select";
  /** Picker 로 재선택한 folderId — drive.file scope 권한 복구용 */
  folderId?: string;
}

export async function updateProject(
  projectId: string,
  ownerUserId: string,
  input: UpdateProjectInput
) {
  const project = await getProject(projectId, ownerUserId);
  if (!project) return null;

  const [updated] = await getDb()
    .update(projects)
    .set({
      ...input,
      updatedAt: new Date(),
    })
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
