import ExcelJS from "exceljs";
import { expect } from "@playwright/test";
import { checkCustomerCosts } from "./customer-costs.mjs";
import { checkEstimateNavigation } from "./estimate-navigation.mjs";

export async function checkImports({ page, origin, step }) {
  step("create isolated import");
  const result = await page.request.post("/api/estimates", {
    headers: { Origin: origin },
    multipart: { file: { name: "pilot.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({name: "Pilot", currency: "USD", monthlyTotal: "8.00"})) } },
  });
  expect(result.status()).toBe(201);
  const { id } = await result.json();
  const versions = async () => (await (await page.request.get("/api/estimates/" + id)).json()).versions;
  await checkEstimateNavigation(page, id, step);
  await page.getByRole("tab", { name: "Versions" }).click();
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Custom").addRows([["Mystery export"], ["Widget", "Place", "Fee"], ["Virtual Machines", "East US", "$10.00"]]);
  const file = { name: "custom.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()) };
  const preview = page.getByRole("button", { name: "Preview changes", exact: true });
  const submit = page.getByRole("button", { name: "Save version", exact: true });
  const mapping = page.getByRole("heading", { name: "Map columns" });
  async function select() {
    await page.getByLabel("Revised workbook").setInputFiles(file);
    await expect(submit).toBeDisabled();
    await preview.click();
    await expect(mapping).toBeVisible();
    await expect(page.getByText(/Version undefined/)).toHaveCount(0);
  }
  step("cancel unmapped revision");
  await select();
  await page.getByRole("button", { name: "Cancel upload" }).click();
  await expect(mapping).toHaveCount(0);
  await expect(submit).toBeDisabled();
  expect(await versions()).toEqual([1]);
  step("map revised workbook and save once");
  await select();
  await page.getByRole("combobox", { name: "Service type" }).selectOption({label: "Widget"});
  await page.getByRole("combobox", { name: "Monthly cost" }).selectOption({label: "Fee"});
  await preview.click();
  const review = page.getByRole("table", { name: "Workbook cost comparison" });
  await expect(review).toBeVisible();
  await expect(review).toContainText("8.00");
  await expect(review).toContainText("10.00");
  expect(await versions()).toEqual([1]);
  await submit.click();
  await expect(page.getByText("Version 2 saved.", {exact: true})).toBeVisible();
  await expect(page.getByText("v2 of 2", {exact: true})).toBeVisible();
  await expect(submit).toBeDisabled();
  expect(await versions()).toEqual([1, 2]);

  step("open and reload the homepage after the signed-in session resolves");
  const account = page.locator(".topbar .account-menu > button");
  const mobile = page.viewportSize().width < 992;
  async function expectHome() {
    await expect(account).toBeVisible();
    await expect(page.locator("#home-title")).toBeVisible();
    await expect(page.locator(".topbar .brand")).toHaveAttribute("href", "/");
    await expect(page).toHaveURL(origin + "/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  await page.goto("/");
  await expectHome();
  await page.reload();
  await expectHome();

  step("navigate deliberately between the homepage and the saved estimate list");
  if (mobile) {
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    const menu = page.getByRole("dialog", { name: "Service menu" });
    await expect(menu.getByRole("link",{ name:"Start an estimate", exact:true })).toHaveAttribute("href","/studio");
  }
  const saved = page.locator(mobile ? 'dialog[open][aria-label="Service menu"]' : ".topbar .top-actions")
    .getByRole("link", { name: "Saved estimates", exact: true });
  await expect(saved).toHaveAttribute("href", "/estimates");
  step("verify the Saved estimates control is visible and unobstructed");
  await expect(saved).toBeInViewport();
  await expect.poll(() => saved.evaluate(link => {
    const rect = link.getBoundingClientRect();
    return link.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  })).toBe(true);
  step("follow the Saved estimates control");
  await saved.click();
  await expect(page).toHaveURL(origin + "/estimates");
  if (mobile) await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await page.locator(".estimate-sidebar").getByRole("link", { name: "Home", exact: true }).click();
  await expectHome();
  await page.getByRole("link", { name: "Open saved estimates" }).click();
  await expect(page).toHaveURL(origin + "/estimates");

  step("workbooks keep their original prices and bytes");
  const upload = page.locator(`a[href="/estimates/${id}?upload=1"]`);
  await expect(upload).toBeVisible();
  await expect(page.locator(`a[href^="/estimates/${id}?refresh="]`)).toHaveCount(0);
  await upload.click();
  await expect(page.getByRole("tab", { name: "Versions" })).toHaveAttribute("aria-selected", "true");
  await page.goto("/estimates/" + id + "?refresh=2");
  await expect(page.getByRole("tab", { name: "Versions" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Refresh Azure pricing" })).toHaveCount(0);
  for (const action of ["preview", "save"]) {
    const blocked = await page.request.post("/api/estimates/" + id + "/refresh/" + action, {
      headers: { Origin: origin },
      data: { expectedVersion: 2, checkedAt: new Date().toISOString(), fingerprint: "0".repeat(64) },
    });
    expect(blocked.status()).toBe(400);
    expect((await blocked.json()).code).toBe("workbook_snapshot");
  }
  const download = await page.request.get("/api/estimates/" + id + "/download?v=2");
  expect((await download.body()).equals(file.buffer)).toBe(true);
  expect(await versions()).toEqual([1, 2]);
  await checkCustomerCosts({ page, origin, step });
}
