import {
  test,
  expect,
  mockGallery,
  project,
  projectId,
  codeId,
} from "./fixtures";
import type { Page } from "@playwright/test";

async function permissionGallery(
  page: Page,
  allowSelection = true,
  allowDownload = true,
) {
  await mockGallery(page, { select: allowSelection });
  const permissions = { allowSelection, allowDownload };
  const saved = new Map<string, { liked: boolean; rating: number | null }>();
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/s/gallery", (route) =>
    route.fulfill({
      json: {
        id: projectId,
        title: "Both permissions",
        hasAccess: true,
        isOwner: false,
        codeId,
        folderId: project.folderId,
        folderVersion: 1,
        ...permissions,
        guest: { ...permissions },
      },
    }),
  );
  await page.route("**/api/s/gallery/selections", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          selections: [...saved].map(([driveFileId, selection]) => ({
            driveFileId,
            ...selection,
          })),
          // A stale evaluation response must not override current metadata permissions.
          guest: { allowDownload: false },
          folderVersion: 1,
        },
      });
    const body = route.request().postDataJSON();
    posts.push(body);
    saved.set(body.driveFileId, {
      ...(saved.get(body.driveFileId) ?? { liked: false, rating: null }),
      ...body,
    });
    return route.fulfill({ json: saved.get(body.driveFileId) });
  });
  return { permissions, saved, posts };
}

test("both permissions show independent download checks and hearts in grid and reels", async ({
  page,
}) => {
  const state = await permissionGallery(page);
  await page.goto("/s/gallery");
  await page
    .getByRole("button", { name: "photo0.jpg 좋아요", exact: true })
    .click();
  await expect.poll(() => state.saved.get("image0")?.liked).toBe(true);
  await expect(
    page.getByRole("checkbox", {
      name: "photo0.jpg 다운로드 선택",
      exact: true,
    }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("button", { name: "다운로드", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("checkbox", { name: "photo1.jpg 다운로드 선택", exact: true })
    .check();
  await expect(
    page.getByText("다운로드 대상 1개", { exact: true }),
  ).toBeVisible();
  expect(state.posts).toHaveLength(1);
  await page.getByRole("button", { name: "photo1.jpg 크게 보기" }).click();
  const checkbox = page.getByRole("checkbox", {
    name: "photo1.jpg 다운로드 선택",
    exact: true,
  });
  await expect(checkbox).toBeChecked();
  await expect(
    page.getByRole("radiogroup", { name: "photo1.jpg 별점" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "photo1.jpg 좋아요", exact: true })
    .click();
  await expect.poll(() => state.saved.get("image1")?.liked).toBe(true);
  await checkbox.uncheck();
  await expect(
    page.getByRole("button", { name: "photo1.jpg 좋아요 해제" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(state.posts).toHaveLength(2);
});

for (const [selection, download] of [
  [true, false],
  [false, true],
]) {
  test(`${selection ? "selection" : "download"} permission alone exposes only permitted actions`, async ({
    page,
  }) => {
    await permissionGallery(page, selection, download);
    await page.goto("/s/gallery");
    await expect(
      page.getByRole("button", { name: "photo0.jpg 좋아요", exact: true }),
    ).toHaveCount(selection ? 1 : 0);
    await page
      .getByRole("checkbox", {
        name: `photo0.jpg ${download ? "다운로드 선택" : "선택"}`,
        exact: true,
      })
      .check();
    await expect(
      page.getByRole("button", { name: "다운로드", exact: true }),
    ).toHaveCount(download ? 1 : 0);
    await page.getByRole("button", { name: "photo0.jpg 크게 보기" }).click();
    await expect(
      page.getByRole("radiogroup", { name: "photo0.jpg 별점" }),
    ).toHaveCount(selection ? 1 : 0);
    await expect(
      page.getByRole("button", { name: "photo0.jpg 좋아요", exact: true }),
    ).toHaveCount(selection ? 1 : 0);
  });
}

test("a minimized download continues while selection and temporary checks change", async ({
  page,
}) => {
  const state = await permissionGallery(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested: string[] = [];
  await page.route("**/api/s/gallery/files/*/raw", async (route) => {
    requested.push(route.request().url());
    expect(route.request().headers()["x-download-id"]).toBeTruthy();
    await held;
    await route
      .fulfill({ body: "photo", contentType: "image/jpeg" })
      .catch(() => {});
  });
  await page.goto("/s/gallery");
  await page
    .getByRole("checkbox", { name: "photo0.jpg 다운로드 선택", exact: true })
    .check();
  await page.getByRole("button", { name: "다운로드", exact: true }).click();
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  await expect.poll(() => requested.length).toBe(1);
  await page
    .getByRole("button", { name: "다운로드를 계속하며 갤러리 보기" })
    .click();
  await page
    .getByRole("button", { name: "photo1.jpg 좋아요", exact: true })
    .click();
  await expect.poll(() => state.saved.get("image1")?.liked).toBe(true);
  await page.getByRole("button", { name: "선택 초기화", exact: true }).click();
  await expect(
    page.getByRole("complementary", { name: "다운로드 진행" }),
  ).toBeVisible();
  const delivered = page.waitForEvent("download");
  release();
  await delivered;
  expect(requested).toHaveLength(1);
  expect(requested[0]).toContain("/image0/raw");
  await expect(
    page.getByRole("complementary", { name: "다운로드 진행" }),
  ).toContainText("다운로드 완료");
});

test("permission change can keep a live download or stop it before saving", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  let current = { ...project, allowSelection: true, allowDownload: true };
  let active = false,
    cancelled = false,
    ended = false;
  let acknowledge!: () => void;
  const ack = new Promise<void>((resolve) => {
    acknowledge = resolve;
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const patches: Record<string, unknown>[] = [];
  await page.route(`**/api/projects/${projectId}/downloads*`, (route) =>
    route.fallback(),
  );
  await page.route(`**/api/projects/${projectId}/downloads`, (route) => {
    active = true;
    return route.fulfill({ status: 201, json: { id: codeId } });
  });
  await page.route(
    `**/api/projects/${projectId}/downloads/${codeId}`,
    (route) => {
      if (route.request().method() === "DELETE") {
        active = false;
        ended = true;
        acknowledge();
        return route.fulfill({ status: 204 });
      }
      return cancelled
        ? route.fulfill({ status: 409, json: { error: "DOWNLOAD_CANCELLED" } })
        : route.fulfill({ json: { id: codeId } });
    },
  );
  await page.route(
    `**/api/projects/${projectId}/files/*/raw`,
    async (route) => {
      await held;
      await route
        .fulfill({ body: "bytes", contentType: "image/jpeg" })
        .catch(() => {});
    },
  );
  await page.route(`**/api/projects/${projectId}`, async (route) => {
    if (route.request().method() === "PATCH") {
      const patch = route.request().postDataJSON();
      patches.push(patch);
      if (active && !patch.interruptDownloads)
        return route.fulfill({
          status: 409,
          json: {
            error: "DOWNLOADS_ACTIVE",
            message:
              "다운로드 1건이 진행 중입니다. 중단한 뒤 권한을 변경할까요?",
          },
        });
      if (patch.interruptDownloads) {
        cancelled = true;
        await ack;
        expect(ended).toBe(true);
      }
      current = { ...current, ...patch };
    }
    return route.fulfill({ json: current });
  });
  await page.goto(`/projects/${projectId}`);
  await page
    .getByRole("checkbox", { name: "photo0.jpg 다운로드 선택", exact: true })
    .check();
  await page.getByRole("button", { name: "다운로드", exact: true }).click();
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  await expect.poll(() => active).toBe(true);
  await page
    .getByRole("button", { name: "다운로드를 계속하며 갤러리 보기" })
    .click();
  const permission = page.getByRole("checkbox", { name: /^다운로드 허용/ });
  await permission.uncheck();
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("다운로드 1건");
    void dialog.dismiss();
  });
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(permission).toBeChecked();
  expect(active).toBe(true);
  expect(cancelled).toBe(false);
  expect(current.allowDownload).toBe(true);
  await permission.uncheck();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect.poll(() => current.allowDownload, { timeout: 8000 }).toBe(false);
  expect(ended).toBe(true);
  expect(patches).toEqual([
    { allowDownload: false },
    { allowDownload: false },
    { allowDownload: false, interruptDownloads: true },
  ]);
  await expect(page.getByText("저장되었습니다.")).toBeVisible();
  release();
});

test("fresh permissions remove original previews without trusting stale selection policy", async ({
  page,
}) => {
  const state = await permissionGallery(page);
  await page.clock.install();
  await page.route("**/api/s/gallery/files/*/preview", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="blue"/></svg>',
    }),
  );
  await page.goto("/s/gallery");
  await page.getByRole("button", { name: "photo0.jpg 크게 보기" }).click();
  await page.getByRole("button", { name: "원본 디테일", exact: true }).click();
  await expect(page.locator("[data-media-viewer] img")).toHaveAttribute(
    "src",
    /\/preview$/,
  );
  state.permissions.allowDownload = false;
  state.permissions.allowSelection = false;
  await page.clock.fastForward(5000);
  await expect(
    page.getByRole("button", { name: "원본 디테일", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "미리보기로 전환" }),
  ).toHaveCount(0);
  await expect(page.locator("[data-media-viewer] img")).toHaveAttribute(
    "src",
    /^data:image/,
  );
  await expect(page.getByRole("radiogroup")).toHaveCount(0);
});

test("permission cancellation terminates ZIP preparation before acknowledging completion", async ({
  page,
}) => {
  await permissionGallery(page);
  await page.addInitScript(() => {
    const state = window as unknown as {
      startZip?: () => void;
      zipTerminated?: boolean;
    };
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker {
      postMessage(message: unknown) {
        state.startZip = () => super.postMessage(message);
      }
      terminate() {
        state.zipTerminated = true;
        super.terminate();
      }
    };
  });
  let cancelled = false,
    ended = false,
    delivered = 0;
  page.on("download", () => delivered++);
  await page.route("**/api/s/gallery/downloads", (route) =>
    route.fulfill({ status: 201, json: { id: codeId } }),
  );
  await page.route(`**/api/s/gallery/downloads/${codeId}`, async (route) => {
    if (route.request().method() === "DELETE") {
      expect(
        await page.evaluate(
          () => (window as unknown as { zipTerminated: boolean }).zipTerminated,
        ),
      ).toBe(true);
      ended = true;
      return route.fulfill({ status: 204 });
    }
    return cancelled
      ? route.fulfill({ status: 409, json: { error: "DOWNLOAD_CANCELLED" } })
      : route.fulfill({ json: { id: codeId } });
  });
  await page.route("**/api/s/gallery/files/*/raw", (route) =>
    route.fulfill({ body: "file bytes", contentType: "image/jpeg" }),
  );
  await page.goto("/s/gallery");
  await page
    .getByRole("checkbox", { name: "photo0.jpg 다운로드 선택", exact: true })
    .check();
  await page.getByRole("button", { name: "다운로드", exact: true }).click();
  const workerCreated = page.waitForEvent("worker");
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  const worker = await workerCreated;
  await worker.evaluate(() => {
    Blob.prototype.arrayBuffer = () => {
      (self as unknown as { zipReading: boolean }).zipReading = true;
      return new Promise<ArrayBuffer>(() => {});
    };
  });
  await page.evaluate(() =>
    (window as unknown as { startZip: () => void }).startZip(),
  );
  await expect
    .poll(() =>
      worker.evaluate(
        () => !!(self as unknown as { zipReading?: boolean }).zipReading,
      ),
    )
    .toBe(true);
  cancelled = true;
  await expect.poll(() => ended, { timeout: 8000 }).toBe(true);
  expect(delivered).toBe(0);
  await expect(
    page.getByText("권한 변경 또는 연결 종료로 다운로드가 중단되었습니다."),
  ).toBeVisible();
});

test("project creation accepts both permissions and rejects neither", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  const created: Record<string, unknown>[] = [];
  await page.route("**/api/projects", (route) => {
    created.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { id: projectId } });
  });
  await page.goto("/projects/new");
  await page.getByLabel("프로젝트 제목").fill("Both");
  await page.getByLabel("Google Drive 폴더 URL").fill(project.folderId);
  await page.getByRole("checkbox", { name: /^다운로드 허용/ }).uncheck();
  await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  await expect(
    page.getByText("셀렉 또는 다운로드 권한을 하나 이상 허용해 주세요.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(created).toHaveLength(0);
  await page.getByRole("checkbox", { name: /^셀렉 허용/ }).check();
  await page.getByRole("checkbox", { name: /^다운로드 허용/ }).check();
  await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  await expect(page).toHaveURL(`/projects/${projectId}`);
  expect(created).toEqual([
    {
      title: "Both",
      folderUrl: project.folderId,
      shareMode: "public",
      allowSelection: true,
      allowDownload: true,
    },
  ]);
});

test("code permission confirmation resets declined changes and interrupts only on acceptance", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  await page.route(`**/api/projects/${projectId}`, (route) =>
    route.fulfill({
      json: { ...project, allowSelection: true, allowDownload: true },
    }),
  );
  let code = {
    id: codeId,
    projectId,
    code: "CODE",
    memo: null,
    expiresAt: null,
    revokedAt: null,
    allowSelection: null as boolean | null,
    allowDownload: null as boolean | null,
  };
  await page.route(`**/api/projects/${projectId}/codes`, (route) =>
    route.fulfill({ json: [code] }),
  );
  const patches: Record<string, unknown>[] = [];
  await page.route(`**/api/projects/${projectId}/codes/${codeId}`, (route) => {
    const patch = route.request().postDataJSON();
    patches.push(patch);
    if (!patch.interruptDownloads)
      return route.fulfill({
        status: 409,
        json: {
          error: "DOWNLOADS_ACTIVE",
          message: "다운로드 2건이 진행 중입니다. 중단한 뒤 권한을 변경할까요?",
        },
      });
    code = { ...code, ...patch };
    return route.fulfill({ json: code });
  });
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "편집", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("셀렉 권한", { exact: true }).selectOption("yes");
  await dialog.getByLabel("원본 다운로드", { exact: true }).selectOption("no");
  page.once("dialog", (prompt) => {
    expect(prompt.message()).toContain("다운로드 2건");
    void prompt.dismiss();
  });
  await dialog.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dialog.getByLabel("셀렉 권한", { exact: true })).toHaveValue(
    "default",
  );
  await expect(dialog.getByLabel("원본 다운로드", { exact: true })).toHaveValue(
    "default",
  );
  expect(patches).toHaveLength(1);
  expect(code.allowDownload).toBeNull();
  await dialog.getByLabel("셀렉 권한", { exact: true }).selectOption("yes");
  await dialog.getByLabel("원본 다운로드", { exact: true }).selectOption("no");
  page.once("dialog", (prompt) => prompt.accept());
  await dialog.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(patches).toHaveLength(3);
  expect(patches[2]).toMatchObject({
    allowSelection: true,
    allowDownload: false,
    interruptDownloads: true,
  });
  expect(code.allowSelection).toBe(true);
  expect(code.allowDownload).toBe(false);
});
