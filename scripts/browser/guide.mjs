import { expect } from "@playwright/test";

export async function checkGuide({page, origin, step}) {
  step("Guide index, bookmarks and a single vertical scroll area");
  await page.goto("/guide");
  const index = page.getByRole("navigation", { name:"Guide topics" });
  const guide = page.locator("main.guide-visual");
  await expect(index).toBeVisible();
  await expect(index.getByRole("link")).toHaveCount(13);
  await expect(page.locator('a[href="/sheets"]')).toHaveCount(0);
  await expect(page.getByRole("banner")).toContainText("Beta");
  await expect(page.getByRole("banner")).toContainText("Cost Management & Governance");
  expect(await index.locator('a').evaluateAll(links=>links.every(a =>
    document.querySelector(a.hash)?.querySelector("h2")
  ))).toBe(true);
  await index.locator('[href="#refresh"]').click();
  await expect(page).toHaveURL(origin + "/guide#refresh");
  await expect(guide.locator("#refresh-title")).toBeInViewport();
  expect(await page.evaluate(() => {
    const title = document.querySelector("#refresh-title").getBoundingClientRect();
    const header = document.querySelector(".portal-bar").getBoundingClientRect();
    return window.scrollY > 0 && title.top >= header.bottom &&
      document.querySelector(".main").scrollTop === 0 &&
      document.documentElement.scrollWidth <= innerWidth + 1;
  })).toBe(true);
  await guide.locator('#refresh a[href="#source"]').last().click();
  await expect(guide.locator("#source-title")).toBeInViewport();
  await guide.locator('#source a[href="#topics"]').first().click();
  await expect(index).toBeInViewport();
  await index.locator('[href="#commit"]').click();
  await guide.locator('#commit .guide-table-view summary').click();
  await expect(guide.locator('#commit table')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}
