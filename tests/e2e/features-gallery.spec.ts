import { test, expect, mockGallery, images, codeId } from "./fixtures";
import { readDownloadBody } from "../../lib/download";

async function selectionState(
  page: import("@playwright/test").Page,
  failFirst = false,
) {
  await mockGallery(page, { select: true, count: 3 });
  const saved = new Map<string, { liked: boolean; rating: number | null }>();
  const posts: Record<string, unknown>[] = [];
  let submittedAt: string | null = null;
  let releaseSubmit!: () => void;
  const held = new Promise<void>((resolve) => {
    releaseSubmit = resolve;
  });
  await page.route("**/api/s/gallery/selections", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          selections: [...saved].map(([driveFileId, value]) => ({
            driveFileId,
            ...value,
          })),
          guest: {
            label: "Recipient",
            allowDownload: false,
            submittedAt,
            maxSelections: 3,
          },
          folderVersion: 1,
        },
      });
    const body = route.request().postDataJSON();
    posts.push(body);
    if (failFirst && posts.length === 1)
      return route.fulfill({ status: 503, json: { error: "TEST" } });
    saved.set(body.driveFileId, {
      ...(saved.get(body.driveFileId) ?? { liked: false, rating: null }),
      ...(body.liked !== undefined ? { liked: body.liked } : {}),
      ...(body.rating !== undefined ? { rating: body.rating } : {}),
    });
    return route.fulfill({ json: saved.get(body.driveFileId) });
  });
  await page.route("**/api/s/gallery/submit", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      codeId,
      folderVersion: 1,
    });
    await held;
    submittedAt = new Date().toISOString();
    await route.fulfill({ json: { submittedAt } });
  });
  return { saved, posts, releaseSubmit };
}

test("grid evaluation, bulk edit and undo preserve fields and lock during final submit", async ({
  page,
}) => {
  const state = await selectionState(page);
  await page.goto("/s/gallery");
  await page
    .getByRole("button", { name: "photo0.jpg 좋아요", exact: true })
    .click();
  await expect.poll(() => state.saved.get("image0")?.liked).toBe(true);
  await page.getByLabel("photo0.jpg 별점 선택").selectOption("4");
  await expect.poll(() => state.saved.get("image0")?.rating).toBe(4);
  await page
    .getByRole("checkbox", { name: "photo0.jpg 선택", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "photo1.jpg 선택", exact: true })
    .click();
  await page.getByLabel("선택 파일 일괄 별점").selectOption("5");
  await expect.poll(() => state.saved.get("image1")?.rating).toBe(5);
  await page.getByRole("button", { name: "마지막 평가 되돌리기" }).click();
  await expect
    .poll(() => state.saved.get("image0"))
    .toEqual({ liked: true, rating: 4 });
  await expect.poll(() => state.saved.get("image1")?.rating).toBe(null);
  await page.getByRole("button", { name: "선택 2개 좋아요" }).click();
  await expect.poll(() => state.saved.get("image1")?.liked).toBe(true);
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "최종 제출", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "선택 2개 좋아요" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "마지막 평가 되돌리기" }),
  ).toBeDisabled();
  await expect(page.getByLabel("photo0.jpg 별점 선택")).toBeDisabled();
  state.releaseSubmit();
  await expect(page.getByText(/최종 제출됨 · 관리자/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "다운로드", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("사진 필터").selectOption("liked");
  await expect(page.locator("[data-file-id]")).toHaveCount(2);
});

test("failed autosave blocks submission and retry restores saved state", async ({
  page,
}) => {
  const state = await selectionState(page, true);
  await page.goto("/s/gallery");
  await page.getByLabel("photo0.jpg 별점 선택").selectOption("5");
  await expect(
    page.getByRole("button", { name: "실패한 변경 다시 저장" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "최종 제출", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "실패한 변경 다시 저장" }).click();
  await expect.poll(() => state.saved.get("image0")?.rating).toBe(5);
  await expect(
    page.getByRole("button", { name: "최종 제출", exact: true }),
  ).toBeEnabled();
  await expect(page.getByLabel("photo0.jpg 별점 선택")).toHaveValue("5");
  expect(state.posts).toHaveLength(2);
});

test("loaded search remains scoped and explicit load-all extends it", async ({
  page,
}) => {
  await mockGallery(page);
  let requests = 0;
  await page.route("**/api/s/gallery/files*", (route) => {
    requests++;
    const next = new URL(route.request().url()).searchParams.has("pageToken");
    return route.fulfill({
      json: {
        images: images(next ? 2 : 50, next ? 50 : 0),
        nextPageToken: next ? null : "second",
      },
    });
  });
  await page.goto("/s/gallery");
  await expect(page.locator("[data-file-id]")).toHaveCount(50);
  await page.getByLabel("불러온 파일명 검색").fill("photo51");
  await expect(page.getByText("조건에 맞는 파일이 없습니다")).toBeVisible();
  expect(requests).toBe(1);
  await page.getByRole("button", { name: "현재 폴더 모두 불러오기" }).click();
  await expect(page.locator("[data-file-id]")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "photo51.jpg 크게 보기" }),
  ).toBeVisible();
  expect(requests).toBe(2);
  await page.getByLabel("불러온 파일명 검색").fill("");
  await page.getByLabel("파일 정렬").selectOption("name");
  await expect(page.locator("[data-file-id]").nth(2)).toHaveAttribute(
    "data-file-id",
    "image10",
  );
  await page.getByLabel("파일 정렬").selectOption("natural");
  await expect(page.locator("[data-file-id]").nth(2)).toHaveAttribute(
    "data-file-id",
    "image2",
  );
});

test("nested folder navigation resets temporary selection and sends bound path", async ({
  page,
}) => {
  await mockGallery(page);
  await page.route("**/api/s/gallery/files*", (route) => {
    const nested =
      new URL(route.request().url()).searchParams.get("path") === "child";
    return route.fulfill({
      json: {
        images: images(2, nested ? 10 : 0),
        folders: nested ? [] : [{ id: "child", name: "Session" }],
        breadcrumbs: [
          { id: "root", name: "Root", path: "" },
          ...(nested ? [{ id: "child", name: "Session", path: "child" }] : []),
        ],
        nextPageToken: null,
      },
    });
  });
  await page.goto("/s/gallery");
  await page
    .getByRole("checkbox", { name: "photo0.jpg 다운로드 선택", exact: true })
    .click();
  await page.getByRole("button", { name: "📁 Session" }).click();
  await expect(page.getByText("다운로드 대상 1개")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "폴더 경로" }),
  ).toContainText("Session");
  await page
    .getByRole("checkbox", { name: "photo10.jpg 다운로드 선택", exact: true })
    .click();
  await page.getByRole("button", { name: "다운로드", exact: true }).click();
  let path = "";
  await page.route("**/api/s/gallery/files/image10/raw?*", (route) => {
    path = new URL(route.request().url()).searchParams.get("path")!;
    return route.fulfill({ body: "image", contentType: "image/jpeg" });
  });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  await download;
  expect(path).toBe("child");
});

test("comparison zoom and media preview respect original access", async ({
  page,
}) => {
  await mockGallery(page, { select: true });
  await page.goto("/s/gallery");
  await page
    .getByRole("checkbox", { name: "photo0.jpg 선택", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "photo1.jpg 선택", exact: true })
    .click();
  const trigger = page.getByRole("button", { name: "선택한 두 사진 비교" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "사진 비교" });
  await expect(dialog.locator("[data-media-viewer]")).toHaveCount(2);
  await dialog
    .getByRole("button", { name: "확대", exact: true })
    .first()
    .click();
  await expect(dialog.locator("[data-media-viewer]").first()).toHaveAttribute(
    "data-zoom",
    "1.5",
  );
  await expect(dialog.getByRole("button", { name: "원본 디테일" })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test.describe("touch and reduced motion", () => {
  test.use({
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    isMobile: true,
  });
  test("touch selects once with 44px targets and pointer cancellation does not drag", async ({
    page,
  }) => {
    await mockGallery(page, { select: true });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/s/gallery");
    const checkbox = page.getByRole("checkbox", {
      name: "photo0.jpg 선택",
      exact: true,
    });
    const bounds = await checkbox.boundingBox();
    expect(bounds!.width).toBeGreaterThanOrEqual(44);
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
    await checkbox.tap();
    await expect(checkbox).toHaveAttribute("aria-checked", "true");
    const grid = page.locator("[data-file-id]").first().locator("../..");
    await grid.dispatchEvent("pointerdown", {
      pointerType: "touch",
      pointerId: 1,
      clientX: 20,
      clientY: 20,
    });
    await grid.dispatchEvent("pointermove", {
      pointerType: "touch",
      pointerId: 1,
      clientX: 300,
      clientY: 500,
    });
    await grid.dispatchEvent("pointercancel", {
      pointerType: "touch",
      pointerId: 1,
    });
    await expect(
      page.getByRole("checkbox", { name: "photo1.jpg 선택", exact: true }),
    ).toHaveAttribute("aria-checked", "false");
    await page.getByRole("button", { name: "photo0.jpg 크게 보기" }).tap();
    expect(
      await page.evaluate(
        () => matchMedia("(prefers-reduced-motion: reduce)").matches,
      ),
    ).toBe(true);
    await expect(
      page.getByRole("button", { name: "다음 이미지" }),
    ).toBeVisible();
  });
});

test("media viewers use authorized previews and download reports received bytes", async ({
  page,
}) => {
  await mockGallery(page);
  const rows = images(3).map((image, i) => ({
    ...image,
    name: i === 0 ? "movie.mp4" : i === 1 ? "document.pdf" : "photo.jpg",
    mimeType:
      i === 0 ? "video/mp4" : i === 1 ? "application/pdf" : "image/jpeg",
    size: "8",
  }));
  await page.route("**/api/s/gallery/files", (route) =>
    route.fulfill({ json: { images: rows, nextPageToken: null } }),
  );
  await page.route("**/api/s/gallery/files/*/preview", (route) =>
    route.fulfill({ body: "", contentType: "application/pdf" }),
  );
  await page.goto("/s/gallery");
  await page.getByRole("button", { name: "movie.mp4 크게 보기" }).click();
  await expect(page.locator("video")).toHaveAttribute(
    "src",
    "/api/s/gallery/files/image0/preview",
  );
  await page.getByRole("button", { name: "릴스 닫기" }).click();
  await page.getByRole("button", { name: "document.pdf 크게 보기" }).click();
  await expect(page.getByTitle("document.pdf PDF")).toHaveAttribute(
    "src",
    "/api/s/gallery/files/image1/preview",
  );
  await page.getByRole("button", { name: "릴스 닫기" }).click();
  await page
    .getByRole("checkbox", { name: "photo.jpg 다운로드 선택", exact: true })
    .click();
  await page.getByRole("button", { name: "다운로드", exact: true }).click();
  await expect(page.getByText(/예상 용량 8 B/)).toBeVisible();
  await page.route("**/api/s/gallery/files/image2/raw", (route) =>
    route.fulfill({
      body: "12345678",
      contentType: "image/jpeg",
      headers: { "Content-Length": "8" },
    }),
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  await download;
  await page.getByText("파일별 전송 결과", { exact: true }).click();
  await expect(
    page.getByText("photo.jpg · ZIP에 포함 · 8 B", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("브라우저에 다운로드를 전달했습니다."),
  ).toBeVisible();
});

test("stream progress observes chunks and cancels the reader", async () => {
  const updates: number[] = [];
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3, 4, 5]));
        controller.close();
      },
    }),
    { headers: { "Content-Length": "5" } },
  );
  const blob = await readDownloadBody(
    response,
    new AbortController().signal,
    (bytes, total) => {
      updates.push(bytes);
      expect(total).toBe(5);
    },
  );
  expect(blob.size).toBe(5);
  expect(updates).toContain(2);
  expect(updates).toContain(5);
  const aborted = new AbortController();
  let cancelled = false;
  const waiting = new Response(
    new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    }),
  );
  const reading = readDownloadBody(waiting, aborted.signal, () => {});
  aborted.abort();
  await expect(reading).rejects.toThrow();
  expect(cancelled).toBe(true);
});
