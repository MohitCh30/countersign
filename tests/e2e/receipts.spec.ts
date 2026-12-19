import { expect, test, type Page } from "@playwright/test";

async function checkWidth(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const links = page.getByRole("navigation").getByRole("link");
  await expect(links).toHaveCount(6);
  for (const link of await links.all()) await expect(link).toBeInViewport({ ratio: 1 });
}

for (const width of [320, 390, 1280]) {
  test(`console and navigation fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/");
    await expect(page.getByRole("textbox", { name: "Shopping request" })).toBeVisible();
    await expect(page.getByText(/No real payments/)).toBeVisible();
    await checkWidth(page);
  });
}

test("a fresh Connect visitor can reject, recover from a network failure and approve one simulated order", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 850 });
  await page.goto("/connect");
  const minted = page.waitForResponse("**/api/mcp/token");
  await page.getByRole("button", { name: "Generate MCP token" }).click();
  const { token } = await (await minted).json();
  await expect(page.getByText("Codex CLI")).toBeVisible();
  await checkWidth(page);
  const call = async (name: string, args: unknown) => {
    const response = await page.request.post("/api/mcp", {
      headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
    expect(response.status()).toBe(200);
    const { result } = await response.json();
    expect(result.isError).toBeFalsy();
    return JSON.parse(result.content[0].text);
  };
  await call("build_cart", { items: [{ offerId: "off_desk-lamp_megamart", qty: 1 }] });
  await call("request_checkout", {});
  await page.goto("/");
  const approve = page.getByRole("button", { name: "Approve demo order" });
  await expect(approve).toHaveCount(1);
  await expect(page.getByText("₹1,548.00", { exact: true })).toBeVisible();
  await checkWidth(page);
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(page.getByText("Checkout rejected.")).toBeVisible();
  await page.reload();
  await expect(approve).toHaveCount(0);
  await call("request_checkout", {});
  await expect(approve).toHaveCount(1, { timeout: 15_000 });
  await page.route("**/api/approvals/*", (route) => route.abort(), { times: 1 });
  await approve.click();
  await expect(page.getByText(/Decision unconfirmed/)).toBeVisible();
  await expect(approve).toBeEnabled();
  await approve.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("No money moved");
  await expect(approve).toHaveCount(0);
  await page.goto("/orders");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await checkWidth(page);
});
