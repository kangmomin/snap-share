import { test, expect, mockGallery, projectId } from "./fixtures";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { uniqueDownloadNames } from "../../lib/download";

async function openDownload(page: import("@playwright/test").Page, count = 3) {
  await mockGallery(page, { count });
  await page.goto("/s/gallery");
  await page.getByRole("checkbox", { name: "photo0.jpg 다운로드 선택", exact: true }).click();
  await page.getByRole("button", { name: `불러온 ${count}개 선택` }).click();
  await page.getByRole("button", { name: "다운로드", exact: true }).click();
}

test("ZIP keeps duplicate, suffixed, case-variant and path names", async ({ page }) => {
  const names = ["same.jpg", "same.jpg", "same (2).jpg", "SAME.JPG", "../same.jpg"];
  await openDownload(page, names.length);
  await page.route("**/api/s/gallery/files/*/raw", (route) => {
    const index = Number(route.request().url().match(/image(\d+)/)![1]);
    return route.fulfill({ contentType: "image/jpeg", headers: { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(names[index])}` }, body: `content-${index}` });
  });
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  const download = await downloaded;
  const archive = await JSZip.loadAsync(await readFile((await download.path())!));
  const entries = Object.values(archive.files);
  expect(entries).toHaveLength(names.length);
  expect(new Set(entries.map((entry) => entry.name.toLowerCase())).size).toBe(names.length);
  expect(entries.every((entry) => !entry.dir && !entry.name.includes("/"))).toBe(true);
  expect((await Promise.all(entries.map((entry) => entry.async("string")))).sort()).toEqual(names.map((_, i) => `content-${i}`).sort());
});

test("ZIP partial success can be saved and retries only failed files", async ({ page }) => {
  await openDownload(page);
  const calls = new Map<string, number>();
  await page.route("**/api/s/gallery/files/*/raw", (route) => {
    const id = route.request().url().match(/image\d+/)![0];
    const count = (calls.get(id) ?? 0) + 1;
    calls.set(id, count);
    return id === "image1" && count === 1 ? route.fulfill({ status: 503 }) : route.fulfill({ contentType: "image/jpeg", body: id });
  });
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  await expect(page.getByRole("button", { name: "실패한 1개 다시 시도" })).toBeVisible();
  const partial = page.waitForEvent("download");
  await page.getByRole("button", { name: "받은 2개만 ZIP 저장" }).click();
  const partialArchive = await JSZip.loadAsync(await readFile((await (await partial).path())!));
  expect(Object.keys(partialArchive.files)).toHaveLength(2);
  const complete = page.waitForEvent("download");
  await page.getByRole("button", { name: "실패한 1개 다시 시도" }).click();
  const archive = await JSZip.loadAsync(await readFile((await (await complete).path())!));
  expect(Object.keys(archive.files)).toHaveLength(3);
  expect(Object.fromEntries(calls)).toEqual({ image0: 1, image1: 2, image2: 1 });
});

test("individual retry does not trigger already delivered files again", async ({ page }) => {
  await openDownload(page);
  const calls = new Map<string, number>();
  let delivered = 0;
  page.on("download", () => delivered++);
  await page.route("**/api/s/gallery/files/*/raw", (route) => {
    const id = route.request().url().match(/image\d+/)![0];
    const count = (calls.get(id) ?? 0) + 1; calls.set(id, count);
    return id === "image1" && count === 1 ? route.fulfill({ status: 500 }) : route.fulfill({ contentType: "image/jpeg", body: id });
  });
  await page.getByRole("radio", { name: /개별 파일/ }).check();
  await page.getByRole("button", { name: "개별 다운로드", exact: true }).click();
  await expect(page.getByRole("button", { name: "실패한 1개 다시 시도" })).toBeVisible();
  await page.getByRole("button", { name: "실패한 1개 다시 시도" }).click();
  await expect(page.getByText("브라우저에 다운로드를 전달했습니다.")).toBeVisible();
  expect(Object.fromEntries(calls)).toEqual({ image0: 1, image1: 2, image2: 1 });
  await expect.poll(() => delivered).toBe(3);
});

test("leaving the owner gallery stops queued downloads", async ({ page }) => {
  await mockGallery(page, { owner: true, count: 10 });
  await page.goto("/dashboard");
  await page.getByRole("link", { name: /Test project/ }).click();
  await page.getByRole("checkbox", { name: "photo0.jpg 다운로드 선택", exact: true }).click();
  await page.getByRole("button", { name: "불러온 10개 선택" }).click();
  await page.getByRole("button", { name: "다운로드", exact: true }).click();
  let requests = 0;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**/api/projects/${projectId}/files/*/raw`, async (route) => {
    requests++; await wait;
    await route.fulfill({ contentType: "image/jpeg", body: "bytes" }).catch(() => {});
  });
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  await expect.poll(() => requests).toBe(3);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "내 프로젝트" })).toBeVisible();
  release();
  await page.waitForTimeout(300);
  expect(requests).toBe(3);
});

test("archive names are valid for common file systems", () => {
  const result = uniqueDownloadNames(["CON", ".", "name ", "a/b.jpg", "a\\b.jpg", "NUL.png", "é.jpg", "e\u0301.jpg"]);
  expect(result).toEqual(["_CON", "image_2", "name", "a_b.jpg", "a_b (2).jpg", "_NUL.png", "é.jpg", "é (2).jpg"]);
});

test("switching download mode resets the previous retry description", async ({ page }) => {
  await openDownload(page);
  await page.route("**/api/s/gallery/files/*/raw", (route) => route.request().url().includes("image1") ? route.fulfill({ status: 503 }) : route.fulfill({ body: "image", contentType: "image/jpeg" }));
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  await expect(page.getByRole("button", { name: "실패한 1개 다시 시도" })).toBeVisible();
  await page.getByRole("radio", { name: /개별 파일/ }).check();
  await expect(page.getByRole("button", { name: "개별 다운로드", exact: true })).toBeVisible();
  await expect(page.getByText(/실패한 파일만 요청합니다/)).toHaveCount(0);
});

test("initial grid defers JSZip and uses its loaded font", async ({ page }) => {
  const { readdir } = await import("node:fs/promises");
  const chunks = await readdir("out/_next/static/chunks");
  const zipChunks: string[] = [];
  for (const chunk of chunks.filter((name) => name.endsWith(".js"))) {
    if ((await readFile(`out/_next/static/chunks/${chunk}`, "utf8")).includes("This method has been removed in JSZip")) zipChunks.push(chunk);
  }
  expect(zipChunks.length).toBeGreaterThan(0);
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  await openDownload(page, 1);
  expect(requested.some((url) => zipChunks.some((chunk) => url.endsWith(chunk)))).toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/Geist/i);
  await page.route("**/api/s/gallery/files/*/raw", (route) => route.fulfill({ body: "image", contentType: "image/jpeg" }));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "ZIP으로 다운로드" }).click();
  await download;
  expect(requested.some((url) => zipChunks.some((chunk) => url.endsWith(chunk)))).toBe(true);
});
