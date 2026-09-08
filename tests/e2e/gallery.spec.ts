import { test, expect, mockGallery, images, codeId, projectId, project } from "./fixtures";

test("guest paging waits for viewport and preserves existing photos after failure", async ({ page }) => {
  await mockGallery(page, { count: 50 });
  let requests = 0;
  let fail = true;
  await page.route("**/api/s/gallery/files*", (route) => {
    requests++;
    if (new URL(route.request().url()).searchParams.has("pageToken")) {
      return fail ? route.fulfill({ status: 500, json: { error: "TEST" } }) : route.fulfill({ json: { images: images(2, 50), nextPageToken: null } });
    }
    return route.fulfill({ json: { images: images(50), nextPageToken: "second" } });
  });
  await page.goto("/s/gallery");
  await expect(page.getByRole("button", { name: /크게 보기/ })).toHaveCount(50);
  await page.waitForTimeout(300);
  expect(requests).toBe(1);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole("button", { name: "추가 사진 다시 시도" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: /크게 보기/ })).toHaveCount(50);
  const afterFailure = requests;
  await page.waitForTimeout(400);
  expect(requests).toBe(afterFailure);
  fail = false;
  await page.getByRole("button", { name: "추가 사진 다시 시도" }).click();
  await expect(page.getByRole("button", { name: /크게 보기/ })).toHaveCount(52);
});

test("explicit URL code replaces an existing guest identity before editing", async ({ page }) => {
  await mockGallery(page, { select: true });
  let identity = codeId;
  let verifications = 0;
  const nextIdentity = "33333333-3333-4333-8333-333333333333";
  await page.route("**/api/s/gallery", (route) => route.fulfill({ json: { id: projectId, title: "Test gallery", purpose: "select", hasAccess: true, isOwner: false, codeId: identity, folderId: project.folderId } }));
  await page.route("**/api/s/gallery/verify", (route) => {
    verifications++;
    expect(route.request().postDataJSON().code).toBe("NEW-CODE");
    identity = nextIdentity;
    return route.fulfill({ json: { ok: true, codeId: identity } });
  });
  let posted: Record<string, unknown> | undefined;
  await page.route("**/api/s/gallery/selections", (route) => {
    if (route.request().method() === "POST") posted = route.request().postDataJSON();
    return route.fulfill({ json: { selections: [] } });
  });
  await page.goto("/s/gallery?code=NEW-CODE");
  await expect(page).toHaveURL(/\/s\/gallery$/);
  expect(verifications).toBe(1);
  await page.getByRole("button", { name: "photo0.jpg 크게 보기" }).click();
  await page.getByRole("radio", { name: "5점", exact: true }).click();
  await expect.poll(() => posted?.codeId).toBe(nextIdentity);
  expect(posted).toEqual({ driveFileId: "image0", codeId: nextIdentity, rating: 5 });
});

test("invalid new URL code keeps old gallery hidden", async ({ page }) => {
  await mockGallery(page);
  await page.route("**/api/s/gallery/verify", (route) => route.fulfill({ status: 401, json: { error: "INVALID" } }));
  await page.goto("/s/gallery?code=INVALID");
  await expect(page.getByText("유효하지 않은 코드입니다.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /크게 보기/ })).toHaveCount(0);
});

for (const firstFails of [false, true]) {
  test(`rating saves preserve the latest click when first request ${firstFails ? "fails" : "is slow"}`, async ({ page }) => {
    await mockGallery(page, { select: true });
    let saved = { liked: false, rating: null as number | null };
    const posts: Record<string, unknown>[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/s/gallery/selections", async (route) => {
      if (route.request().method() !== "POST") return route.fulfill({ json: { selections: [{ driveFileId: "image0", ...saved }] } });
      const patch = route.request().postDataJSON();
      posts.push(patch);
      if (posts.length === 1) { await held; if (firstFails) return route.fulfill({ status: 500, json: { error: "TEST" } }); }
      saved = { ...saved, ...(patch.rating !== undefined ? { rating: patch.rating } : {}), ...(patch.liked !== undefined ? { liked: patch.liked } : {}) };
      return route.fulfill({ json: saved });
    });
    await page.goto("/s/gallery");
    await page.getByRole("button", { name: "photo0.jpg 크게 보기" }).click();
    await page.getByRole("radio", { name: "1점", exact: true }).click();
    await expect.poll(() => posts.length).toBe(1);
    await page.getByRole("radio", { name: "5점", exact: true }).click();
    await expect(page.getByRole("radio", { name: "5점", exact: true })).toHaveAttribute("aria-checked", "true");
    expect(posts).toHaveLength(1);
    release();
    await expect.poll(() => saved.rating).toBe(5);
    await expect(page.getByRole("radio", { name: "5점", exact: true })).toHaveAttribute("aria-checked", "true");
    expect(posts).toHaveLength(2);
  });
}

test("rating keyboard stays in its group and reels preserves the current photo", async ({ page }) => {
  await mockGallery(page, { select: true });
  await page.goto("/s/gallery");
  await page.getByRole("button", { name: "photo0.jpg 크게 보기" }).click();
  const first = page.getByRole("radio", { name: "1점", exact: true });
  await first.focus();
  await first.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "2점", exact: true })).toBeFocused();
  await expect(page.getByRole("radiogroup")).toHaveAttribute("aria-label", "photo0.jpg 별점");
  await page.getByRole("button", { name: "다음 이미지" }).click();
  await expect(page.getByRole("radiogroup")).toHaveAttribute("aria-label", "photo1.jpg 별점");
  await page.getByRole("button", { name: "릴스 닫기" }).click();
  await expect(page.getByRole("button", { name: "photo1.jpg 크게 보기" })).toBeFocused();
  await page.getByRole("button", { name: "릴스", exact: true }).click();
  await expect(page.getByRole("radiogroup")).toHaveAttribute("aria-label", "photo1.jpg 별점");
});

test("blocked localStorage and unavailable thumbnails do not remove photos", async ({ page }) => {
  await mockGallery(page);
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Storage disabled", "SecurityError"); } }));
  await page.route("**/api/s/gallery/files*", (route) => route.fulfill({ json: { images: [{ ...images(1)[0], thumbnailUrl: "", fullUrl: "" }], nextPageToken: null } }));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/s/gallery");
  await page.getByRole("button", { name: "지금은 둘러보기" }).click();
  await expect(page.getByRole("button", { name: "photo0.jpg 크게 보기" })).toContainText("미리보기를 불러올 수 없습니다");
  await expect(page.getByRole("checkbox", { name: "photo0.jpg 다운로드 선택" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a delayed previous code verification cannot replace the newer guest", async ({ page }) => {
  await mockGallery(page, { select: true });
  const nextId = "33333333-3333-4333-8333-333333333333";
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const verified: string[] = [];
  await page.route("**/api/s/gallery/verify", async (route) => {
    const code = route.request().postDataJSON().code;
    verified.push(code);
    if (code === "A") await held;
    await route.fulfill({ headers: { "Set-Cookie": `test_guest=${code}; Path=/; HttpOnly; SameSite=Lax` }, json: { ok: true } }).catch(() => {});
  });
  await page.route("**/api/s/gallery", (route) => {
    const cookie = route.request().headers().cookie ?? "";
    return route.fulfill({ json: { id: projectId, title: "Test gallery", purpose: "select", hasAccess: true, isOwner: false, folderId: project.folderId, codeId: cookie.includes("test_guest=B") ? nextId : codeId } });
  });
  let posted: Record<string, unknown> | undefined;
  await page.route("**/api/s/gallery/selections", (route) => {
    if (route.request().method() === "POST") posted = route.request().postDataJSON();
    return route.fulfill({ json: { selections: [] } });
  });
  try {
    await page.goto("/s/gallery?code=A");
    await expect.poll(() => verified).toEqual(["A"]);
    await page.evaluate(() => history.pushState(null, "", "/s/gallery?code=B"));
    await expect(page).toHaveURL(/\/s\/gallery$/);
    release();
    await page.getByRole("button", { name: "photo0.jpg 크게 보기" }).click();
    await page.getByRole("radio", { name: "5점", exact: true }).click();
    await expect.poll(() => posted?.codeId).toBe(nextId);
    expect((await page.context().cookies()).find((cookie) => cookie.name === "test_guest")?.value).toBe("B");
    expect(verified).toEqual(["A", "B"]);
  } finally { release(); }
});
