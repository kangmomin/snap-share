import { getDb } from "@/lib/db/client";
import { shareCodes, projects } from "@/lib/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import { getProject } from "@/lib/projects";
import { generateUniqueId } from "@/lib/unique-id";

async function codeExists(candidate: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: shareCodes.id })
    .from(shareCodes)
    .where(eq(shareCodes.code, candidate))
    .limit(1);
  return rows.length > 0;
}

export function listCodes(projectId: string, ownerUserId: string) {
  // owner 검증: projects 테이블과 조인하지 않고 getProject 를 먼저 호출한 후 사용하는 방식.
  // 직접 subquery 없이 simple join 로 처리한다.
  return getDb()
    .select({
      id: shareCodes.id,
      projectId: shareCodes.projectId,
      code: shareCodes.code,
      memo: shareCodes.memo,
      expiresAt: shareCodes.expiresAt,
      createdAt: shareCodes.createdAt,
      revokedAt: shareCodes.revokedAt,
    })
    .from(shareCodes)
    .innerJoin(projects, eq(shareCodes.projectId, projects.id))
    .where(
      and(
        eq(shareCodes.projectId, projectId),
        eq(projects.userId, ownerUserId)
      )
    )
    .orderBy(shareCodes.createdAt);
}

export interface IssueCodeInput {
  memo?: string;
  expiresAt?: Date | null;
}

export async function issueCode(
  projectId: string,
  ownerUserId: string,
  input: IssueCodeInput = {}
) {
  // owner 검증
  const project = await getProject(projectId, ownerUserId);
  if (!project) return null;

  const code = await generateUniqueId(16, codeExists, "공유 코드");

  const [created] = await getDb()
    .insert(shareCodes)
    .values({
      projectId,
      code,
      memo: input.memo ?? null,
      expiresAt: input.expiresAt ?? null,
    })
    .returning();

  return created;
}

export interface UpdateCodeInput {
  memo?: string | null;
  expiresAt?: Date | null;
}

export async function updateCode(
  codeId: string,
  projectId: string,
  ownerUserId: string,
  input: UpdateCodeInput
) {
  // owner 검증
  const project = await getProject(projectId, ownerUserId);
  if (!project) return null;

  const [updated] = await getDb()
    .update(shareCodes)
    .set(input)
    .where(
      and(
        eq(shareCodes.id, codeId),
        eq(shareCodes.projectId, projectId)
      )
    )
    .returning();

  return updated ?? null;
}

export async function revokeCode(
  codeId: string,
  projectId: string,
  ownerUserId: string
) {
  // owner 검증
  const project = await getProject(projectId, ownerUserId);
  if (!project) return false;

  const [updated] = await getDb()
    .update(shareCodes)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(shareCodes.id, codeId),
        eq(shareCodes.projectId, projectId)
      )
    )
    .returning();

  return !!updated;
}

type ProjectRow = typeof projects.$inferSelect;

/**
 * verifyCode 결과 — 호출자가 만료/유효하지 않음을 구분할 수 있도록 reason 노출.
 *
 * - ok=true : 정상 검증
 * - reason="EXPIRED": 코드는 존재하지만 만료됨
 * - reason="INVALID": 존재하지 않거나 revoke 된 코드 (=> slug/code 미스매치 포함)
 */
export type VerifyResult =
  | { ok: true; project: ProjectRow; codeId: string }
  | { ok: false; reason: "EXPIRED" }
  | { ok: false; reason: "INVALID" };

/**
 * slug + code 로 공유 코드를 검증한다.
 *
 * 만료와 단순 무효(없음/revoke됨) 를 구분하기 위해 만료 조건을 SQL 에서 빼고
 * 애플리케이션 레벨에서 비교한다. (revoke 된 코드는 INVALID 로 처리한다 —
 * "취소되었음" 을 굳이 누설할 필요가 없고, 만료와 별도로 메시지를 만들 요구도 없음.)
 */
export async function verifyCode(slug: string, code: string): Promise<VerifyResult> {
  const [row] = await getDb()
    .select({
      codeId: shareCodes.id,
      expiresAt: shareCodes.expiresAt,
      project: {
        id: projects.id,
        userId: projects.userId,
        title: projects.title,
        folderId: projects.folderId,
        shareMode: projects.shareMode,
        purpose: projects.purpose,
        slug: projects.slug,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      },
    })
    .from(shareCodes)
    .innerJoin(projects, eq(shareCodes.projectId, projects.id))
    .where(
      and(
        eq(shareCodes.code, code),
        eq(projects.slug, slug),
        isNull(shareCodes.revokedAt)
      )
    )
    .limit(1);

  if (!row) {
    return { ok: false, reason: "INVALID" };
  }

  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
    return { ok: false, reason: "EXPIRED" };
  }

  return { ok: true, project: row.project, codeId: row.codeId };
}
