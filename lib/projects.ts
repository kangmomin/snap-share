import { getDb } from "@/lib/db/client";
import { projects } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { extractFolderId } from "@/lib/folderId";
import { generateUniqueId } from "@/lib/unique-id";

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
  folderUrl: string;
  shareMode?: "token" | "public";
}

export async function createProject(input: CreateProjectInput) {
  const { userId, title, folderUrl, shareMode = "token" } = input;

  const folderId = extractFolderId(folderUrl);
  if (!folderId) {
    throw new Error("올바른 Google Drive 폴더 URL 또는 ID를 입력해 주세요.");
  }

  const slug = await generateUniqueId(12, slugExists, "slug");

  const [created] = await getDb()
    .insert(projects)
    .values({
      userId,
      title,
      folderId,
      shareMode,
      slug,
    })
    .returning();

  return created;
}

export interface UpdateProjectInput {
  title?: string;
  shareMode?: "token" | "public";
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
