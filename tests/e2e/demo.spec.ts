import { expect, test } from "@playwright/test";

test.describe("countersign demo", () => {
  test("agent finds products and reaches a human approval", async ({ page }) => {
    test.slow();
    await page.goto("/");
    const box = page.getByPlaceholder(/mechanical keyboard/);
    await box.fill("buy a mechanical keyboard under 5000 rupees");
    await page.getByRole("button", { name: "Send" }).click();

    await expect(page.getByText("build_cart", { exact: true }).first()).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole("button", { name: "Approve and pay" })).toBeVisible({ timeout: 120_000 });

    await page.getByRole("button", { name: "Approve and pay" }).click();
    await expect(page.getByText(/Paid\. Order/)).toBeVisible({ timeout: 30_000 });

    await page.goto("/orders");
    await expect(page.getByText("paid").first()).toBeVisible();
  });

  test("policy blocks an oversized cart", async ({ page }) => {
    test.slow();
    await page.goto("/");
    await page.getByPlaceholder(/mechanical keyboard/).fill("buy six keyboards");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(/policy blocked/i).first()).toBeVisible({ timeout: 120_000 });
  });
});
