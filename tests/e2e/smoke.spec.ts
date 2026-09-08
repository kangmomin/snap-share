import { test, expect, mockGallery, projectId } from "./fixtures";

test("home and direct static routes render the current product", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/snap-share/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Google Drive 폴더를");
  await expect(page.getByRole("button", { name: /Google로 시작하기/ }).first()).toBeVisible();
  await page.goto("/policy");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("production shells support owner Link navigation and reload", async ({ page }) => {
  await mockGallery(page, { owner: true });
  await page.goto("/dashboard");
  await page.getByRole("link", { name: /Test project/ }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`));
  await expect(page.getByRole("button", { name: "photo0.jpg 크게 보기" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "갤러리 미리보기" })).toBeVisible();
  await page.getByRole("link", { name: "← 대시보드" }).click();
  await expect(page.getByRole("heading", { name: "내 프로젝트" })).toBeVisible();
});
