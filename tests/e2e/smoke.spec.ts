import { test, expect } from "@playwright/test";

/**
 * 스모크 테스트: 로그인 페이지가 정상적으로 렌더링되는지 확인한다.
 * OAuth 의존성 때문에 실제 로그인 플로우는 자동화하지 않는다.
 */
test("홈페이지가 렌더링되고 Google 로그인 버튼이 표시된다", async ({ page }) => {
  await page.goto("/");

  // 타이틀 확인
  await expect(page).toHaveTitle(/Snap Share/);

  // 앱 제목 텍스트 확인
  await expect(page.getByRole("heading", { name: "Snap Share" })).toBeVisible();

  // Google 로그인 버튼 확인 (미로그인 상태)
  await expect(page.getByRole("button", { name: /Google로 로그인/ })).toBeVisible();
});
