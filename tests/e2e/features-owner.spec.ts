import {
  test,
  expect,
  mockGallery,
  images,
  project,
  projectId,
  codeId,
} from "./fixtures";
import { readFile } from "node:fs/promises";

test("code batch issue, policy edit, QR fallback and batch revoke work together", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  let codes = [
    {
      id: codeId,
      code: "FIRST",
      memo: "Alice",
      expiresAt: null,
      revokedAt: null as string | null,
      createdAt: new Date().toISOString(),
      allowDownload: null as boolean | null,
      maxUses: null as number | null,
      maxSelections: null as number | null,
    },
  ];
  const payloads: Record<string, unknown>[] = [];
  await page.route(`**/api/projects/${projectId}/codes`, (route) =>
    route.fulfill({ json: codes }),
  );
  await page.route(`**/api/projects/${projectId}/codes/batch`, (route) => {
    const body = route.request().postDataJSON();
    payloads.push(body);
    codes = [
      ...codes,
      ...body.recipients.map((memo: string, i: number) => ({
        ...codes[0],
        id: `recipient-${i}`,
        code: `NEW-${i}`,
        memo,
      })),
    ];
    return route.fulfill({ status: 201, json: codes.slice(1) });
  });
  await page.route(`**/api/projects/${projectId}/codes/${codeId}`, (route) => {
    const body = route.request().postDataJSON();
    payloads.push(body);
    codes[0] = { ...codes[0], ...body };
    return route.fulfill({ json: codes[0] });
  });
  await page.route(`**/api/projects/${projectId}/codes/revoke`, (route) => {
    const body = route.request().postDataJSON();
    payloads.push(body);
    codes = codes.map((code) =>
      body.codeIds.includes(code.id)
        ? { ...code, revokedAt: new Date().toISOString() }
        : code,
    );
    return route.fulfill({ status: 204 });
  });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
    }),
  );
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "수신자별 일괄 발급" }).click();
  await page.getByLabel("수신자 이름 (한 줄에 한 명)").fill("Bob\nCara");
  await page.getByRole("button", { name: "발급", exact: true }).click();
  await expect(page.getByText("NEW-1", { exact: true })).toBeVisible();
  expect(payloads[0].recipients).toEqual(["Bob", "Cara"]);
  await page.getByRole("button", { name: "편집", exact: true }).first().click();
  await page.getByLabel("메모 (선택)").fill("Alice edited");
  await page.getByLabel("원본 다운로드", { exact: true }).selectOption("no");
  await page.getByLabel("평가 가능 파일 수 (비우면 무제한)").fill("2");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "저장", exact: true })
    .click();
  await expect(page.getByText("Alice edited", { exact: true })).toBeVisible();
  expect(payloads[1]).toMatchObject({ allowDownload: false, maxSelections: 2 });
  await page
    .getByRole("button", { name: "링크 복사", exact: true })
    .first()
    .click();
  await expect(page.getByLabel("직접 복사할 공유 링크")).toHaveValue(
    /\/s\/gallery\?code=FIRST$/,
  );
  await expect(
    page.getByRole("img", { name: "갤러리 공유 QR 코드" }),
  ).toBeVisible();
  await page.getByLabel("Bob 코드 선택").check();
  await page.getByLabel("Cara 코드 선택").check();
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "선택 2개 회수" }).click();
  await expect(page.getByText("취소됨", { exact: true })).toHaveCount(2);
  expect(payloads[2].codeIds).toEqual(["recipient-0", "recipient-1"]);
});

test("results resolve renamed files, export safe CSV, compare recipients and filter unanimous votes", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  await page.route(`**/api/projects/${projectId}`, (route) =>
    route.fulfill({ json: { ...project, purpose: "select" } }),
  );
  const participants = [
    { codeId, label: "Alice" },
    { codeId: "second", label: "Bob" },
    { codeId: "third", label: "Not yet evaluated" },
  ];
  const common = {
    driveFileId: "image0",
    fileName: "=1+1.jpg",
    updatedAt: new Date().toISOString(),
    codeMemo: null,
    codeLabel: "Recipient",
    folderPath: "child",
  };
  const rows = [
    { ...common, codeId, liked: true, rating: 5 },
    { ...common, codeId: "second", liked: true, rating: 3 },
  ];
  let refreshes = 0;
  await page.route(`**/api/projects/${projectId}/selections`, (route) => {
    refreshes++;
    return route.fulfill({ json: { rows, participants } });
  });
  await page.route(`**/api/projects/${projectId}/files/resolve`, (route) => {
    expect(route.request().postDataJSON().files[0].path).toBe("child");
    return route.fulfill({
      json: {
        files: [
          {
            id: "image0",
            status: "renamed",
            image: {
              ...images(1)[0],
              name: "renamed.jpg",
              folderPath: "child",
            },
          },
        ],
        checkedAt: new Date().toISOString(),
      },
    });
  });
  await page.route(`**/api/projects/${projectId}/events`, (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          codeId,
          kind: "submitted",
          detail: {},
          createdAt: new Date().toISOString(),
        },
      ],
    }),
  );
  await page.goto(`/projects/${projectId}/selections`);
  await expect(page.getByText("현재 이름: renamed.jpg")).toBeVisible();
  await page.getByRole("button", { name: "개인별 선택 비교" }).click();
  await expect(page.getByRole("table")).toContainText("미평가");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV 내보내기" }).click();
  const text = await readFile((await (await download).path())!, "utf8");
  expect(text).toContain("'=1+1.jpg");
  expect(text).toContain('"4"');
  await page.getByLabel("모두 좋아요", { exact: true }).check();
  await expect(page.getByText("조건에 맞는 결과가 없습니다.")).toBeVisible();
  await page.getByLabel("모두 좋아요", { exact: true }).uncheck();
  await page.getByLabel("결과 평가자 필터").selectOption("second");
  await page.getByLabel("결과 최소 별점").selectOption("4");
  await expect(page.getByText("조건에 맞는 결과가 없습니다.")).toBeVisible();
  await page.getByLabel("결과 최소 별점").selectOption("3");
  await expect(page.getByRole("heading", { name: "=1+1.jpg" })).toBeVisible();
  await page.getByRole("button", { name: "결과 새로고침" }).click();
  await expect.poll(() => refreshes).toBe(2);
  await page.getByText("변경 이력", { exact: true }).click();
  await expect(page.getByText("Alice · 최종 제출")).toBeVisible();
});

test("viewer sees results and preview without original, editing or history controls", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  await page.route(`**/api/projects/${projectId}`, (route) =>
    route.fulfill({ json: { ...project, purpose: "select", role: "viewer" } }),
  );
  await page.goto(`/projects/${projectId}`);
  await expect(
    page.getByRole("heading", { name: "프로젝트 설정" }),
  ).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "공유 코드" })).toHaveCount(0);
  await page
    .getByRole("checkbox", { name: "photo0.jpg 선택", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "다운로드", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "photo0.jpg 크게 보기" }).click();
  await expect(page.getByRole("button", { name: "원본 디테일" })).toHaveCount(
    0,
  );
});

test("dashboard favorites, archive restore and notification preferences persist", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  let current = {
    ...project,
    lifecycle: "active",
    favorite: false,
    purpose: "select",
  };
  let notice = {
    enabled: true,
    events: [
      {
        id: 1,
        projectId,
        title: "Test project",
        recipient: "Alice",
        createdAt: new Date().toISOString(),
        unread: true,
      },
    ],
  };
  await page.route("**/api/projects", (route) =>
    route.fulfill({ json: [current] }),
  );
  await page.route(`**/api/projects/${projectId}`, (route) => {
    if (route.request().method() === "PATCH")
      current = { ...current, ...route.request().postDataJSON() };
    return route.fulfill({ json: current });
  });
  await page.route(`**/api/projects/${projectId}/favorite`, (route) => {
    current = { ...current, ...route.request().postDataJSON() };
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/account/notifications", (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      notice = {
        ...notice,
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        events: notice.events.map((event) =>
          body.read ? { ...event, unread: false } : event,
        ),
      };
    }
    return route.fulfill({ json: notice });
  });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Test project 즐겨찾기" }).click();
  await expect(
    page.getByRole("button", { name: "Test project 즐겨찾기" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("프로젝트 검색").fill("missing");
  await expect(page.getByText("표시할 프로젝트가 없습니다")).toBeVisible();
  await page.getByLabel("프로젝트 검색").fill("");
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "보관", exact: true }).click();
  await expect(page.getByText("표시할 프로젝트가 없습니다")).toBeVisible();
  await page.getByLabel("프로젝트 보관 상태").selectOption("archived");
  await page.getByRole("button", { name: "복원", exact: true }).click();
  await page.getByLabel("프로젝트 보관 상태").selectOption("active");
  await expect(
    page.getByRole("link", { name: /Test project 셀렉 허용/ }),
  ).toBeVisible();
  await page.getByText("완료 알림 (1개 새 알림)", { exact: true }).click();
  await page.getByRole("button", { name: "모두 읽음" }).click();
  await expect(
    page.getByText("완료 알림 (0개 새 알림)", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("앱 내 제출 완료 알림 표시").click();
  await expect(page.getByLabel("앱 내 제출 완료 알림 표시")).not.toBeChecked();
});

test("account export, device revoke, private disconnect and typed deletion are reviewable", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  let devices = [
    {
      id: "current",
      device: "Current browser",
      current: true,
      lastSeenAt: new Date().toISOString(),
    },
    {
      id: "other",
      device: "Other browser",
      current: false,
      lastSeenAt: new Date().toISOString(),
    },
  ];
  let connected = true;
  const deleted: string[] = [];
  await page.route("**/api/account/sessions", (route) =>
    route.fulfill({ json: devices }),
  );
  await page.route("**/api/account/sessions/other", (route) => {
    devices = devices.filter((d) => d.id !== "other");
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/account/drive", (route) => {
    if (route.request().method() === "DELETE") {
      connected = false;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: { connected } });
  });
  await page.route("**/api/account/export", (route) =>
    route.fulfill({
      json: { user: { email: "owner@example.test" }, projects: [project] },
    }),
  );
  await page.route("**/api/account", (route) => {
    expect(route.request().postDataJSON()).toEqual({ confirmation: "DELETE" });
    deleted.push(route.request().method());
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        user: deleted.length
          ? null
          : { id: "owner", email: "owner@example.test" },
      },
    }),
  );
  await page.goto("/account");
  await expect(
    page.getByRole("button", { name: "계정 영구 삭제" }),
  ).toBeDisabled();
  await page
    .getByText("Other browser", { exact: true })
    .locator("../..")
    .getByRole("button", { name: "로그아웃", exact: true })
    .click();
  await expect(page.getByText("Other browser", { exact: true })).toHaveCount(0);
  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "계정 데이터 내보내기" }).click();
  const data = JSON.parse(
    await readFile((await (await exported).path())!, "utf8"),
  );
  expect(data.user.email).toBe("owner@example.test");
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "연결 해제", exact: true }).click();
  await expect(page.getByText("연결되지 않음", { exact: true })).toBeVisible();
  await page.getByLabel("탈퇴하려면 DELETE 입력").fill("delete");
  await expect(
    page.getByRole("button", { name: "계정 영구 삭제" }),
  ).toBeDisabled();
  await page.getByLabel("탈퇴하려면 DELETE 입력").fill("DELETE");
  await page.getByRole("button", { name: "계정 영구 삭제" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(deleted).toEqual(["DELETE"]);
});

test("folder diagnosis distinguishes partial counts and hides stale results after input changes", async ({
  page,
}) => {
  await mockGallery(page, { owner: true });
  await page.route("**/api/drive/diagnose", (route) =>
    route.fulfill({
      json: {
        name: "Confirmed folder",
        mediaCount: 40,
        previewCount: 35,
        folderCount: 10,
        hasMore: true,
      },
    }),
  );
  await page.goto(`/projects/${projectId}`);
  await page.getByLabel(/Drive 폴더 URL/).fill("folder123456");
  await page.getByRole("button", { name: "폴더 연결 미리 확인" }).click();
  await expect(page.getByText(/Confirmed folder · 미디어 40개/)).toContainText(
    "첫 50개 항목 기준, 더 있음",
  );
  await page.getByLabel(/Drive 폴더 URL/).fill("anotherfolder");
  await expect(page.getByText(/Confirmed folder/)).toHaveCount(0);
});
