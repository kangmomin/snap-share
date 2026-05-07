import { getDb } from "@/lib/db/client";
import { shareCodes, projects } from "@/lib/db/schema";
import { eq, and, isNull, or, gt } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { getProject } from "@/lib/projects";

const codeAlphabet = customAlphabet(
  "abcdefghijklmnopqrstuvwxyz0123456789",
  16
);

/** 16자 코드 생성. 충돌 시 최대 5회 재시도 */
async function generateUniqueCode(): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const candidate = codeAlphabet();
    const existing = await getDb()
      .select({ id: shareCodes.id })
      .from(shareCodes)
      .where(eq(shareCodes.code, candidate))
      .limit(1);
    if (existing.length === 0) return candidate;
  }
  throw new Error("공유 코드 생성 실패: 5회 충돌");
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

  const code = await generateUniqueCode();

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

/**
 * slug + code 로 공유 코드를 검증한다.
 * revoke 되지 않고 만료되지 않은 코드 + 슬러그 일치 시 { project, codeId } 반환.
 */
export async function verifyCode(slug: string, code: string) {
  const now = new Date();

  const [row] = await getDb()
    .select({
      codeId: shareCodes.id,
      project: {
        id: projects.id,
        userId: projects.userId,
        title: projects.title,
        folderId: projects.folderId,
        shareMode: projects.shareMode,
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
        isNull(shareCodes.revokedAt),
        or(
          isNull(shareCodes.expiresAt),
          gt(shareCodes.expiresAt, now)
        )
      )
    )
    .limit(1);

  if (!row) return null;

  return { project: row.project, codeId: row.codeId };
}
