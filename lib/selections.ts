import { getDb } from "@/lib/db/client";
import { selections, shareCodes, projects } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";

export interface UpsertSelectionInput {
  projectId: string;
  codeId: string;
  driveFileId: string;
  fileName: string;
  liked: boolean;
  /** 1-5 또는 null(미부여) */
  rating: number | null;
}

/**
 * (project, code, drive_file) 조합으로 게스트 평가를 upsert.
 * onConflictDoUpdate 로 동일 조합이면 liked/rating/fileName/updatedAt 갱신.
 *
 * fileName 도 갱신 대상에 포함 — Drive 에서 파일 이름이 바뀌었을 때 결과 화면 라벨이
 * 자연스럽게 따라가도록.
 */
export async function upsertSelection(input: UpsertSelectionInput) {
  const { projectId, codeId, driveFileId, fileName, liked, rating } = input;

  const [row] = await getDb()
    .insert(selections)
    .values({
      projectId,
      codeId,
      driveFileId,
      fileName,
      liked,
      rating,
    })
    .onConflictDoUpdate({
      target: [
        selections.projectId,
        selections.codeId,
        selections.driveFileId,
      ],
      set: {
        liked,
        rating,
        fileName,
        updatedAt: new Date(),
      },
    })
    .returning();

  return row;
}

/** 특정 게스트(codeId) 의 모든 평가 — 갤러리 진입 시 초기 상태 복원용 */
export function listGuestSelections(projectId: string, codeId: string) {
  return getDb()
    .select({
      driveFileId: selections.driveFileId,
      liked: selections.liked,
      rating: selections.rating,
    })
    .from(selections)
    .where(
      and(
        eq(selections.projectId, projectId),
        eq(selections.codeId, codeId)
      )
    );
}

/**
 * 관리자(owner) 가 받아보는 결과 — 모든 평가 raw 행을 share_codes.memo 와 join.
 *
 * 집계는 응답 가공 단계에서 수행한다 (이미지별 좋아요 수 / 별점 분포 등).
 * SQL 에서 GROUP BY 로 미리 집계하면 평가자별 raw 데이터를 잃기 때문에 raw 를 그대로 반환.
 */
export async function listProjectSelections(
  projectId: string,
  ownerUserId: string
) {
  // owner 검증 (projects.user_id = ownerUserId)
  return getDb()
    .select({
      driveFileId: selections.driveFileId,
      fileName: selections.fileName,
      liked: selections.liked,
      rating: selections.rating,
      updatedAt: selections.updatedAt,
      codeMemo: shareCodes.memo,
      codeLabel: shareCodes.code,
    })
    .from(selections)
    .innerJoin(shareCodes, eq(selections.codeId, shareCodes.id))
    .innerJoin(projects, eq(selections.projectId, projects.id))
    .where(
      and(
        eq(selections.projectId, projectId),
        eq(projects.userId, ownerUserId)
      )
    )
    .orderBy(selections.driveFileId, selections.updatedAt);
}
