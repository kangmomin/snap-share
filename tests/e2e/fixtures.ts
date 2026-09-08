import { test as base, expect, type Page } from "@playwright/test";
import type { DriveImage } from "../../types/drive";
import { randomUUID } from "node:crypto";

export const projectId = "11111111-1111-4111-8111-111111111111";
export const codeId = "22222222-2222-4222-8222-222222222222";
export const project = { id: projectId, userId: "owner", title: "Test project", folderId: "folder123456", resourceKey: "", shareMode: "public", purpose: "download", slug: "gallery", createdAt: "2026-09-08T00:00:00Z", updatedAt: "2026-09-08T00:00:00Z" };
export function images(count: number, offset = 0): DriveImage[] {
  const src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="lightblue"/></svg>')}`;
  return Array.from({ length: count }, (_, i) => ({ id: `image${i + offset}`, name: `photo${i + offset}.jpg`, mimeType: "image/jpeg", thumbnailUrl: src, fullUrl: src }));
}
export async function mockGallery(page: Page, options: { select?: boolean; count?: number; owner?: boolean } = {}) {
  const rows = images(options.count ?? 3);
  await page.route("**/api/s/gallery", (route) => route.fulfill({ json: { id: projectId, title: "Test gallery", purpose: options.select ? "select" : "download", hasAccess: true, isOwner: false, codeId, folderId: project.folderId } }));
  await page.route("**/api/s/gallery/files*", (route) => route.fulfill({ json: { images: rows, nextPageToken: null } }));
  await page.route("**/api/s/gallery/selections", (route) => route.fulfill({ json: { selections: [] } }));
  if (options.owner) {
    await page.route("**/api/me", (route) => route.fulfill({ json: { user: { id: "owner", name: "Owner", email: "owner@example.test", image: "" } } }));
    await page.route("**/api/projects", (route) => route.fulfill({ json: [project] }));
    await page.route(`**/api/projects/${projectId}`, (route) => route.fulfill({ json: project }));
    await page.route(`**/api/projects/${projectId}/codes`, (route) => route.fulfill({ json: [] }));
    await page.route(`**/api/projects/${projectId}/files*`, (route) => route.fulfill({ json: { images: rows, nextPageToken: null } }));
  }
  return rows;
}

export const test = base.extend({
  page: async ({ page }, runPage) => {
    const downloads = new Set<string>();
    await page.addInitScript(() => { try { localStorage.setItem("snapshare_login_dismissed", "1"); } catch {} });
    await page.route("**/api/**", (route) => {
      const download = new URL(route.request().url()).pathname.match(/^\/api\/(?:projects|s)\/[^/]+\/downloads(?:\/([^/]+))?$/);
      if (download) {
        if (route.request().method() === "POST") {
          const id = randomUUID(); downloads.add(id);
          return route.fulfill({ status: 201, json: { id } });
        }
        if (route.request().method() === "DELETE") {
          downloads.delete(download[1]);
          return route.fulfill({ status: 204 });
        }
        return downloads.has(download[1]) ? route.fulfill({ json: { id: download[1] } }) : route.fulfill({ status: 409, json: { error: "DOWNLOAD_CANCELLED" } });
      }
      if (new URL(route.request().url()).pathname === "/api/me") return route.fulfill({ json: { user: null } });
      return route.fulfill({ status: 404, json: { error: "UNMOCKED_API" } });
    });
    await runPage(page);
  },
});
export { expect };
