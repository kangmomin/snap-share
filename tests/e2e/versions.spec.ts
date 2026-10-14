import { test, expect, mockGallery, project, projectId, images } from "./fixtures";

const retouch = "33333333-3333-4333-8333-333333333333";

test("guest switches to a retouch version that loads its own folder without evaluation", async ({ page }) => {
  await mockGallery(page, { select: true });
  await page.route("**/api/s/gallery", (route) =>
    route.fulfill({
      json: {
        id: projectId,
        title: "Test gallery",
        allowSelection: true,
        allowDownload: true,
        hasAccess: true,
        isOwner: false,
        codeId: "22222222-2222-4222-8222-222222222222",
        folderId: project.folderId,
        primaryVersionName: "셀렉",
        versions: [{ id: retouch, name: "1차 보정", published: true, allowDownload: true }],
      },
    }),
  );
  const versionRequests: string[] = [];
  await page.route("**/api/s/gallery/files*", (route) => {
    const version = new URL(route.request().url()).searchParams.get("version") ?? "";
    versionRequests.push(version);
    return route.fulfill({
      json: { images: version ? images(2, 10) : images(3), nextPageToken: null },
    });
  });
  await page.goto("/s/gallery");
  await expect(page.getByRole("tab", { name: "셀렉" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "photo0.jpg 좋아요", exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "1차 보정" }).click();
  await expect(page.getByRole("button", { name: "photo10.jpg 크게 보기" })).toBeVisible();
  expect(versionRequests).toContain(retouch);
  await expect(page.getByRole("button", { name: /좋아요/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "photo10.jpg 다운로드 선택", exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "셀렉" }).click();
  await expect(page.getByRole("button", { name: "photo0.jpg 좋아요", exact: true })).toBeVisible();
});

test("owner adds a retouch version from a separate Drive link", async ({ page }) => {
  await mockGallery(page, { owner: true });
  let versions: object[] = [];
  let created: Record<string, unknown> | undefined;
  await page.route(`**/api/projects/${projectId}/versions`, (route) => {
    if (route.request().method() === "POST") {
      created = route.request().postDataJSON();
      versions = [{ id: retouch, name: created!.name, source: "link", folderId: "edited", published: true, allowDownload: true, position: 0 }];
      return route.fulfill({ status: 201, json: versions[0] });
    }
    return route.fulfill({ json: { primaryName: "셀렉", versions } });
  });
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "버전 추가" }).click();
  await expect(page.getByLabel("버전 이름")).toHaveValue("1차 보정");
  await page.getByLabel("버전 폴더 URL").fill("https://drive.google.com/drive/folders/edited123");
  await page.getByRole("button", { name: "버전 추가" }).click();
  expect(created).toEqual({
    name: "1차 보정",
    source: "link",
    folderUrl: "https://drive.google.com/drive/folders/edited123",
    published: true,
    allowDownload: true,
  });
  await expect(page.getByRole("tab", { name: "1차 보정" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "1차 보정 게스트 공개" })).toBeChecked();
});

test("owner limits a share code to selected versions", async ({ page }) => {
  await mockGallery(page, { owner: true });
  await page.route(`**/api/projects/${projectId}/versions`, (route) =>
    route.fulfill({
      json: {
        primaryName: "셀렉",
        versions: [{ id: retouch, name: "1차 보정", source: "link", folderId: "edited", published: true, allowDownload: true, position: 0 }],
      },
    }),
  );
  const code = { id: "44444444-4444-4444-8444-444444444444", code: "ABCD1234", memo: "신부", expiresAt: null, createdAt: "2026-09-08T00:00:00Z", revokedAt: null, versionIds: null as string[] | null };
  let patched: Record<string, unknown> | undefined;
  await page.route(`**/api/projects/${projectId}/codes`, (route) => route.fulfill({ json: [code] }));
  await page.route(`**/api/projects/${projectId}/codes/${code.id}`, (route) => {
    patched = route.request().postDataJSON();
    code.versionIds = patched!.versionIds as string[];
    return route.fulfill({ json: code });
  });
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "편집" }).click();
  const dialog = page.getByRole("dialog", { name: "공유 코드 편집" });
  await expect(dialog.getByRole("radio", { name: /공개된 모든 버전/ })).toBeChecked();
  await dialog.getByRole("radio", { name: "선택한 버전만" }).check();
  await dialog.getByRole("checkbox", { name: "셀렉" }).uncheck();
  await expect(dialog.getByText("셀렉 버전을 빼면 이 코드로는 평가와 최종 제출을 할 수 없습니다.")).toBeVisible();
  await dialog.getByRole("checkbox", { name: "1차 보정" }).uncheck();
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("접근할 버전을 하나 이상 선택해 주세요.");
  expect(patched).toBeUndefined();

  await dialog.getByRole("checkbox", { name: "1차 보정" }).check();
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog).toBeHidden();
  expect(patched?.versionIds).toEqual([retouch]);
  await expect(page.getByText("접근 버전: 1차 보정")).toBeVisible();
});

test("guest without primary access opens their only allowed version", async ({ page }) => {
  await mockGallery(page, { select: true });
  const meta = {
    id: projectId,
    title: "Test gallery",
    allowSelection: true,
    allowDownload: true,
    hasAccess: true,
    isOwner: false,
    codeId: "22222222-2222-4222-8222-222222222222",
    folderId: project.folderId,
    primaryVersionName: "셀렉",
    primaryAccessible: false,
    guest: { allowSelection: false, allowDownload: true },
    versions: [{ id: retouch, name: "1차 보정", published: true, allowDownload: true }],
  };
  await page.route("**/api/s/gallery", (route) => route.fulfill({ json: meta }));
  const versionRequests: string[] = [];
  await page.route("**/api/s/gallery/files*", (route) => {
    versionRequests.push(new URL(route.request().url()).searchParams.get("version") ?? "");
    return route.fulfill({ json: { images: images(2, 10), nextPageToken: null } });
  });
  await page.goto("/s/gallery");
  await expect(page.getByRole("button", { name: "photo10.jpg 크게 보기" })).toBeVisible();
  expect(versionRequests).not.toContain("");
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /좋아요/ })).toHaveCount(0);

  meta.versions = [];
  await page.reload();
  await expect(page.getByText("이 공유 코드로 볼 수 있는 버전이 아직 없습니다.")).toBeVisible();
});

test("owner picks a version subfolder from the dedicated subfolder list", async ({ page }) => {
  await mockGallery(page, { owner: true });
  let created: Record<string, unknown> | undefined;
  await page.route(`**/api/projects/${projectId}/versions`, (route) => {
    if (route.request().method() === "POST") {
      created = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { id: retouch, ...created } });
    }
    return route.fulfill({ json: { primaryName: "셀렉", versions: [] } });
  });
  await page.route(`**/api/projects/${projectId}/subfolders`, (route) =>
    route.fulfill({ json: { folders: [{ id: "retouch1", name: "보정본" }] } }),
  );
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "버전 추가" }).click();
  await page.getByRole("radio", { name: "프로젝트 폴더의 하위 폴더" }).check();
  await page.getByRole("combobox").filter({ hasText: "폴더를 선택하세요" }).selectOption("retouch1");
  await page.getByRole("button", { name: "버전 추가" }).click();
  await expect.poll(() => created?.folderId).toBe("retouch1");
  expect(created?.source).toBe("subfolder");
});
