import { expect, test } from "@playwright/test";

test.describe("워크스페이스", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    // 브라우저 안 DuckDB 로드 + 가상 데이터 적재
    await expect(page.getByTestId("tables")).toContainText("order_items", { timeout: 30_000 });
  });

  test("각본 데모: 1차 검증 실패 → 수정 → 통과", async ({ page }) => {
    await page.getByRole("button", { name: "각본 재생" }).click();
    const timeline = page.getByTestId("timeline");
    await expect(timeline).toContainText("1차 답 — 검산 실패", { timeout: 15_000 });
    await expect(page.getByTestId("verdict")).toContainText("오류를 찾아 고친 뒤 검산 통과 (2회 시도)", { timeout: 15_000 });
    await expect(timeline).toContainText("2차 답 — 검산 통과");
    // 8개 지점 결과
    await expect(page.getByTestId("result").locator("tbody tr")).toHaveCount(8);
    await expect(page.getByTestId("checks")).toContainText("항목별 합계 = 전체 합계");
    // AI에게 보낸 내용: 최종 결과 표는 보내지 않음을 명시
    await expect(page.getByTestId("ledger")).toContainText("최종 결과 표는 보내지 않습니다");
    await expect(page.getByTestId("ledger")).toContainText("표 구조");
    await page.screenshot({ path: "test-results/scripted-demo.png", fullPage: true });
  });

  test("실제 LLM 모드: 키가 없으면 이유를 보여준다", async ({ page }) => {
    await page.getByText("실제 LLM", { exact: true }).click();
    await page.getByRole("button", { name: "지점별 상반기 매출을 보여줘" }).click();
    await page.getByRole("button", { name: "분석" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "ANTHROPIC_API_KEY" })).toBeVisible({ timeout: 15_000 });
  });

  test("키보드만으로 각본 재생", async ({ page }) => {
    await page.getByRole("button", { name: "각본 재생" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("verdict")).toBeVisible({ timeout: 15_000 });
  });
});

test("404 페이지", async ({ page }) => {
  const res = await page.goto("/nope");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading")).toContainText("페이지를 찾을 수 없습니다");
});
