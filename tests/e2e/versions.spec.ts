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
