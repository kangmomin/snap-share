import { test, expect, mockGallery, images, projectId, project, codeId } from "./fixtures";

test("folder changes reset selections while title-only edits keep file pages", async ({ page }) => {
  await mockGallery(page, { owner: true });
  let current = { ...project };
  let fileRequests = 0;
  await page.route(`**/api/projects/${projectId}`, (route) => {
    if (route.request().method() === "PATCH") {
      const patch = route.request().postDataJSON();
      current = { ...current, ...(patch.title ? { title: patch.title } : {}), ...(patch.folderUrl ? { folderId: "newfolder1234" } : {}) };
    }
    return route.fulfill({ json: current });
  });
  await page.route(`**/api/projects/${projectId}/files*`, (route) => {
    fileRequests++;
    return route.fulfill({ json: { images: images(3, current.folderId === project.folderId ? 0 : 10), nextPageToken: null } });
  });
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("checkbox", { name: "photo0.jpg 다운로드 선택", exact: true }).click();
  await page.getByLabel("제목", { exact: true }).fill("Renamed");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Renamed", exact: true })).toBeVisible();
  expect(fileRequests).toBe(1);
  await expect(page.getByText("다운로드 대상 1개")).toBeVisible();
  await page.getByLabel(/Drive 폴더 URL/).fill("newfolder1234");
  await page.getByLabel("폴더 변경 시 기존 데이터").selectOption("keep");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("button", { name: "photo10.jpg 크게 보기" })).toBeVisible();
  await expect(page.getByText("다운로드 대상 1개")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "다운로드", exact: true })).toHaveCount(0);
  expect(fileRequests).toBe(2);
});

test("failed code list does not block gallery and owner paging uses actual visibility", async ({ page }) => {
  await mockGallery(page, { owner: true, count: 50 });
  await page.route(`**/api/projects/${projectId}/codes`, (route) => route.fulfill({ status: 500, json: { error: "TEST" } }));
  let calls = 0;
  await page.route(`**/api/projects/${projectId}/files*`, (route) => {
    calls++;
    const next = new URL(route.request().url()).searchParams.has("pageToken");
    return route.fulfill({ json: { images: images(next ? 2 : 50, next ? 50 : 0), nextPageToken: next ? null : "next" } });
  });
  await page.goto(`/projects/${projectId}`);
  const first = page.getByRole("button", { name: "photo0.jpg 크게 보기" });
  await first.scrollIntoViewIfNeeded();
  await expect(first).toBeVisible();
  expect(calls).toBe(1);
  await page.getByRole("button", { name: "photo49.jpg 크게 보기" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: /크게 보기/ })).toHaveCount(52);
  expect(calls).toBe(2);
});

test("neutral results are excluded and identical labels remain separate voters", async ({ page }) => {
  await mockGallery(page, { owner: true });
  await page.route(`**/api/projects/${projectId}`, (route) => route.fulfill({ json: { ...project, purpose: "select" } }));
  const common = { fileName: "photo.jpg", updatedAt: "2026-09-08T00:00:00Z", codeMemo: "same memo", codeLabel: "same suffix" };
  await page.route(`**/api/projects/${projectId}/selections`, (route) => route.fulfill({ json: { rows: [
    { ...common, codeId, driveFileId: "one", liked: true, rating: 5 },
    { ...common, codeId: "another", driveFileId: "one", liked: false, rating: 3 },
    { ...common, codeId, driveFileId: "neutral", liked: false, rating: null },
  ] } }));
  await page.goto(`/projects/${projectId}/selections`);
  await expect(page.getByText(/평가된 이미지/)).toHaveText("평가된 이미지 1개 · 평가자 2명 · 필터 결과 1개");
  await page.getByText("평가자별 보기").click();
  await expect(page.getByText("same memo", { exact: true })).toHaveCount(2);
});

test("code expiration updates without another interaction", async ({ page }) => {
  await mockGallery(page, { owner: true });
  const now = new Date();
  await page.clock.install({ time: now });
  await page.route(`**/api/projects/${projectId}/codes`, (route) => route.fulfill({ json: [{ id: codeId, projectId, code: "EXPIRING", memo: null, expiresAt: new Date(now.getTime() + 10_000).toISOString(), revokedAt: null, createdAt: now.toISOString() }] }));
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByText("활성", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "링크 복사", exact: true })).toBeVisible();
  await page.clock.fastForward(11_000);
  await expect(page.getByText("만료", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "링크 복사", exact: true })).toHaveCount(0);
});

test("owner query failures offer retry and expired sessions offer login", async ({ page }) => {
  await mockGallery(page, { owner: true });
  let status = 500;
  await page.route("**/api/projects", (route) => route.fulfill({ status, json: { error: status === 401 ? "Unauthorized" : "TEST" } }));
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "다시 시도" })).toBeVisible();
  status = 401;
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.getByRole("link", { name: "다시 로그인" })).toHaveAttribute("href", "/api/auth/google/start?redirect=%2Fdashboard");
});
