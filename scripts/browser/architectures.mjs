import { expect } from "@playwright/test";
import { checkMotion } from "./flow.mjs";

export async function checkArchitecture({page, step}) {
  step("Architecture request, database response and publication");
  await page.route("**/api/cost-models?batch=*", route => route.fulfill({json: {results: []}}));
  await page.goto("/architectures/serverless-api");
  const map = page.locator("figure:has([data-ops-view])");
  const view = name => map.locator('[data-ops-view="' + name + '"]');
  await expect(view("full")).toHaveAttribute("aria-pressed", "true");
  await expect(map.locator('[data-ops-node^="cost-"]')).toHaveCount(6);
  const links = map.locator("[data-flow-from]");
  await expect(links).toHaveCount(5);
  expect(await links.evaluateAll(items => items.map(el => [el.dataset.flowFrom, el.dataset.flowTo]))).toEqual([
    ["source", "cost-0"], ["cost-0", "cost-1"], ["cost-1", "cost-3"], ["cost-3", "return-3"], ["return-3", "cost-2"],
  ]);
  await map.getByRole("button", {name:"Play operations flow"}).click();
  await checkMotion(links);
  const security = map.locator("[data-protects]");
  await expect(security).toHaveCount(3);
  await checkMotion(security.locator("svg"));
  await map.locator('[data-ops-node="cost-1"]').click();
  await expect(page.getByRole("dialog")).toContainText("Authenticated backend call");
  await page.keyboard.press("Escape");
  await view("workload").click();
  await expect(map).toContainText("Durable data");
  await expect(map).toContainText("Azure Functions → Blob Storage");
  step("Architecture identity checks and recovery");
  await view("security").click();
  await expect(map).toContainText("Audit and response");
  await checkMotion(security.locator("svg"));
  for (const gate of await security.all()) {
    await gate.click();
    await expect(page.getByRole("dialog")).toContainText("Enforcement point");
    await page.keyboard.press("Escape");
  }
  for (const name of ["audit", "governance", "recovery"]) {
    await view(name).click();
    await expect(view(name)).toHaveAttribute("aria-pressed", "true");
    await checkMotion(links);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}
