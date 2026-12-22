import { expect } from "@playwright/test";

// Use the signed-in, isolated Azure import created by checkImports.
export async function checkEstimateNavigation(page, id, step) {
  step("review pricing links and open More tools");
  await page.goto("/estimates");
  const mobile = page.viewportSize().width < 992;
  const sidebar = page.locator(".estimate-sidebar");
  const estimate = page.locator(`.estimate-name a[href="/estimates/${id}"]`);
  await expect(estimate).toBeVisible();
  if (mobile) await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(sidebar.locator('a[aria-current="page"]')).toHaveText("Calculator estimates");
  await expect(sidebar.locator(".nav a")).toHaveText([
    "Calculator estimates", "Overview", "Cost modeling", "Azure Pricing by Service",
    "Compare VM sizes", "AI costs", "Microsoft Fabric", "AVD costing",
  ]);
  await expect(sidebar.locator('a[href="/pricing-by-service"]')).toHaveCount(1);
  const more = sidebar.getByRole("button", { name: "More tools" });
  const tools = page.getByRole("dialog", { name: "More tools" });
  await more.click();
  await expect(tools).toBeVisible();
  for (const path of ["/architectures", "/studio/changes", "/capacity", "/demo", "/docs", "/guide", "/audit", "/organization", "/feedback", "/settings#formats"]) {
    await expect(sidebar.locator(`a[href="${path}"]`)).toHaveCount(0);
    await expect(tools.locator(`a[href="${path}"]`)).toHaveCount(1);
  }
  await expect(tools.locator('a[href="/azure-resources"]')).toHaveCount(0);
  await expect(tools.getByRole("button", { name: "Send feedback" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tools).toHaveCount(0);
  await expect(more).toBeFocused();
  if (mobile) await page.locator(".nav-toggle").click();

  step("find saved estimates and reveal extra filters");
  const library = page.locator(".estimate-library");
  await expect(library.getByRole("button", { name: "Upload calculator export" })).toBeVisible();
  await expect(library.locator("#estimate-filters")).toBeHidden();
  await expect(library.locator(".num strong").first()).toBeVisible();
  expect(await library.evaluate(el => [el, el.querySelector(".table-wrap")].every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
  const search = library.getByRole("searchbox");
  await search.fill("no matching import in this fixture");
  await expect(estimate).toHaveCount(0);
  await library.getByRole("button", { name: "Clear all" }).click();
  await expect(estimate).toBeVisible();
  const filters = library.getByRole("button", { name: /^Filters/ });
  await filters.click();
  const category = library.getByRole("combobox", { name: "Category" });
  await category.selectOption({ index: 1 });
  await filters.click();
  await expect(filters).toHaveText("Filters (1)");
  const view = library.getByRole("combobox", { name: "View", exact: true });
  await view.selectOption("archived");
  await expect(library.getByText("No estimates in this view.")).toBeVisible();
  await expect(filters).toHaveText("Filters");
  await view.selectOption("active");
  await estimate.click();

  step("show line items before optional analysis and manage controls");
  const tab = name => page.getByRole("tab", { name, exact: true });
  await expect(tab("Line items")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Line items" })).toBeVisible();
  await expect(page.locator(".estimate-sidebar .nav [aria-current=page]")).toHaveText("Calculator estimates");
  const growth = page.getByRole("heading", { name: "Cost over 1, 3 and 5 years" });
  const copy = page.getByRole("button", { name: "Copy Meridian link" });
  await expect(growth).toBeHidden();
  await expect(copy).toBeHidden();
  await tab("Analysis").click();
  await expect(growth).toBeVisible();
  await tab("Analysis").press("ArrowRight");
  await expect(tab("Manage")).toBeFocused();
  await expect(copy).toBeVisible();
  await expect(page.locator(".estimate-manage summary")).toHaveText(["Sharing & Access", "Comments", "Audit trail"]);
  const audit = page.waitForResponse(res => res.url().endsWith("/api/estimates/" + id + "/audit"));
  await page.locator(".estimate-manage summary").filter({ hasText: "Audit trail" }).click();
  expect((await audit).ok()).toBe(true);
  await tab("Manage").press("Home");
  await expect(tab("Line items")).toBeFocused();
  await expect(copy).toBeHidden();
}
