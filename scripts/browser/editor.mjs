import { expect } from "@playwright/test";
import axe from "axe-core";
import { readFile } from "node:fs/promises";

const name = "Toronto application";
const role = "Application servers";
const button = (scope, name) => scope.getByRole("button", {name, exact: true});
const amount = quantity => "CAD " + (100 * quantity).toFixed(2);

async function fits(page) {
  const overflow = await page.evaluate(() =>
    Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);
  expect(overflow, "Page-wide horizontal overflow").toBeLessThanOrEqual(1);
}

async function focusCycle(page, trigger, title, close) {
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", {name: title});
  await expect(dialog).toBeVisible();
  const first = button(dialog, "Close");
  await expect(first).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(first).not.toBeFocused();
  expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  await fits(page);
  if (close === "escape") await page.keyboard.press("Escape");
  if (close === "close") await first.click();
  if (close === "backdrop") await dialog.click({position: {x: 2, y: 2}});
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
}

async function checkLabels(page) {
  await expect(page.getByRole("combobox", {name: "Group lines by"})).toBeVisible();
  const roles = page.getByRole("textbox", {name: /^Role for Virtual Machines/});
  await expect(roles).toHaveCount(2);
  const names = await roles.evaluateAll(inputs => inputs.map(input => input.getAttribute("aria-label")));
  expect(new Set(names).size).toBe(2);
  await page.addScriptTag({content: axe.source});
  const violations = await page.evaluate(async () => {
    const report = await window.axe.run(document.querySelector(".workspace"), {
      runOnly: {type: "rule", values: ["label", "select-name"]},
    });
    return report.violations.map(v => [v.id, v.nodes.map(n => n.target)]);
  });
  expect(violations).toEqual([]);
}

// CAD 3,600 per VM over 36 months. Every live pricing request stays in the browser.
function fixture(draft, id) {
  return {
    ...draft, id, serviceName: "Virtual Machines", serviceFamily: "Compute",
    spec: "2 D4s v5 (4 vCPUs, 16 GB RAM) (3 year reserved), Linux · 730 h/month · monthly billing",
    group: "Web", hybridBenefit: null, notes: "", components: [],
    prices: {standard: {unit: "hour", payg: 0.3, ri3: 3600}}, priceSource: "snapshot",
    pricedCurrency: "CAD", pricedAt: "2026-01-01T00:00:00.000Z", draft,
  };
}

export async function checkEditor({page, origin, id, step}) {
  const path = "/s/" + id;
  const api = origin + "/api/sheets/" + id;
  const title = page.getByRole("textbox", {name: "Saved quote", exact: true});
  const rows = page.locator("article[data-line]");
  const row = rows.first();
  const saved = page.locator(".sheet-actions [role=status]");
  const saveNow = button(page.locator(".sheet-actions"), "Save now");
  const wouldWarn = () => page.evaluate(() =>
    !window.dispatchEvent(new Event("beforeunload", {cancelable: true})));
  const add = button(page, "Add a service");
  const quantity = row.getByRole("spinbutton", {name: "Quantity", exact: true});
  const more = async label => {
    await page.locator(".sheet-actions summary").click();
    await page.getByRole("menuitem", {name: label, exact: true}).click();
  };
  const verify = async count => {
    await expect(title).toHaveValue(name);
    await expect(row.locator(".spec")).toContainText(count + " D4s v5");
    await expect(row.locator(".spec")).toContainText("3 year reserved");
    await expect(row.locator(".spec")).toContainText("730 h/month");
    await expect(row.locator(".figure").filter({hasText: "Monthly"})).toContainText(amount(count));
    await fits(page);
  };

  step("create sheet and check keyboard focus");
  await page.goto(path);
  await expect(title).toHaveValue("VM draft");
  await expect(saveNow).toBeDisabled();
  expect(await wouldWarn()).toBe(false);
  const share = button(page.locator(".sheet-actions"), "Share");
  for (const close of ["escape", "close", "backdrop"]) {
    await focusCycle(page, share, "Share this sheet", close);
  }
  await focusCycle(page, add, "Add to this BOM", "escape");

  step("close only the topmost sharing dialog");
  await share.click();
  const sharing = page.getByRole("dialog", {name: "Share this sheet"});
  await button(sharing, "Create read-only link").click();
  const revoke = button(sharing, "Revoke");
  await revoke.focus();
  await page.keyboard.press("Enter");
  const confirm = page.getByRole("dialog", {name: "Revoke share link"});
  await expect(button(confirm, "Cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(revoke).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(share).toBeFocused();

  step("quote service presets and inline help");
  await add.click();
  const chooser = page.getByRole("dialog", {name: "Add to this BOM"});
  const select = label => chooser.getByRole("combobox", {name: label, exact: true});
  for (const [service, field] of [
    [/^Virtual Machines/, "Hours / month"], [/^Azure Kubernetes Service/, "Nodes"],
    [/^Managed Disks/, "Count"], [/^Managed Cassandra/, "Node SKU"],
    [/^Azure Managed Redis/, "SKU"], [/^Storage account/, "Capacity GB"],
    [/^Data transfer/, "Gigabytes / month"], [/^Azure SQL Database/, "SKU"],
    [/^Log Analytics/, "GB ingested"], [/^Any Azure service/, "Region"],
  ]) {
    await chooser.getByRole("button", {name: service}).click();
    await expect(select(field)).toHaveAccessibleDescription(/Example/);
    if (field === "Hours / month") {
      await select(field).selectOption("176");
      await select(field).selectOption("custom");
      const custom = chooser.getByRole("spinbutton", {name: "Custom Hours / month"});
      await expect(custom).toHaveValue("176");
      await custom.fill("190.5");
      await expect(custom).toHaveValue("190.5");
    }
    if (service.test("Azure Managed Redis")) {
      await select("Tier").selectOption("Memory Optimized");
      await expect(select(field)).toHaveValue("M20");
      await expect(select(field).locator('[value="B20"]')).toHaveCount(0);
    }
    if (service.test("Managed Disks")) {
      await select("Series").selectOption("premium-v2");
      await select("Capacity per disk (GiB)").selectOption("32");
      await expect(select("IOPS per disk").locator('[value="40000"]')).toHaveCount(0);
    }
    await fits(page);
    await button(chooser, "Back").click();
  }
  await button(chooser, "Close").click();

  step("add VM while preserving title edits");
  const delayed = Promise.withResolvers();
  let quotes = 0;
  await page.route("**/api/prices/quote", async route => {
    const {currency, drafts} = route.request().postDataJSON();
    const index = ++quotes;
    if (index === 1) await delayed.promise;
    const [draft] = drafts;
    if (currency !== "CAD" || draft.model !== "ri-3" || draft.sku !== "Standard_D4s_v5" ||
        draft.region !== "canadacentral" || draft.quantity !== 2 || draft.hoursPerMonth !== 730) {
      return route.fulfill({status: 400, json: {error: "Unexpected VM configuration"}});
    }
    const line = fixture(draft, index === 1 ? "aaaaf0011111" : "bbbbf0022222");
    await route.fulfill({json: {lines: [line], warnings: [], unitsPerUsd: 1.4, fxSource: "live"}});
  });
  const addVm = async () => {
    await add.click();
    const picker = page.getByRole("dialog", {name: "Add to this BOM"});
    await picker.getByRole("button", {name: /^Virtual Machines/}).click();
    await picker.getByLabel("Workload role").fill(role);
    const started = page.waitForRequest("**/api/prices/quote");
    await button(picker, "Add to BOM").click();
    await started;
  };
  try {
    await addVm();
    const changed = page.waitForResponse(r => r.url() === api && r.request().method() === "PATCH");
    await title.fill(name);
    expect((await changed).ok()).toBe(true);
    await expect(saved).toHaveText("Saved");
  } finally {
    delayed.resolve();
  }
  await verify(2);
  await expect(saved).toHaveText("Saved");
  await page.reload();
  await verify(2);
  await expect(rows).toHaveCount(1);

  step("invalid VM counts and write failure");
  await button(row, "Edit").click();
  const quickCount = row.getByRole("combobox", {name: "Quantity presets"});
  await expect(quickCount).toHaveAccessibleDescription(/Example/);
  await quickCount.selectOption("4");
  await expect(quantity).toHaveValue("4");
  await verify(4);
  for (const invalid of ["-1", "", "1.5"]) {
    await quantity.fill(invalid);
    await expect(quantity).toHaveAttribute("aria-invalid", "true");
    await expect(saved).not.toHaveText("Saved");
    await expect(saveNow).toBeDisabled();
    expect(await wouldWarn()).toBe(true);
  }
  await quantity.fill("0");
  await saveNow.click();
  await expect(saved).toHaveText("Saved");
  expect(await wouldWarn()).toBe(false);
  await page.reload();
  await verify(0);
  await button(row, "Edit").click();
  // Keep the outage active through Print. On a busy runner the 700 ms
  // autosave may fire first, and Print will then issue its own save.
  const failSave = route => route.request().method() === "PATCH"
    ? route.fulfill({status: 503, json: {error: "Synthetic write failure"}})
    : route.continue();
  await page.route(api, failSave);
  await quantity.fill("2");
  await more("Print quote");
  await expect(saved).toHaveText("Not saved");
  expect(await wouldWarn()).toBe(true);
  const brand = page.locator("a.portal-brand");
  const leaving = page.waitForEvent("dialog");
  const following = brand.click();
  const warning = await leaving;
  expect(warning.message()).toContain("Leave without saving");
  await warning.dismiss();
  await following;
  await expect(quantity).toHaveValue("2");
  await expect(page).toHaveURL(origin + path);
  await page.unroute(api, failSave);
  await button(page, "Retry save").click();
  await expect(saved).toHaveText("Saved");
  expect(await wouldWarn()).toBe(false);

  step("print during an outstanding write");
  const held = Promise.withResolvers();
  await page.route(api, async route => {
    await held.promise;
    await route.continue();
  }, {times: 1});
  try {
    const started = page.waitForRequest(r => r.url() === api && r.method() === "PATCH");
    await quantity.fill("4");
    await started;
    await quantity.fill("8");
    await more("Print quote");
  } finally {
    held.resolve();
  }
  await expect(page).toHaveURL(origin + path + "/quote");
  const quote = page.locator("article.quote");
  await expect(quote.getByRole("heading", {name})).toBeVisible();
  await expect(quote.locator(".quote-top")).toContainText(amount(8));
  const printed = quote.locator("tbody tr");
  await expect(printed).toHaveCount(1);
  for (const item of [role, "8 D4s v5", "730 h/month", "3-year RI", amount(8)]) {
    await expect(printed).toContainText(item);
  }
  await fits(page);
  await page.goto(path);
  await page.reload();
  await verify(8);

  step("export immediate edits and reload");
  await button(row, "Edit").click();
  await quantity.fill("4");
  const pending = page.waitForEvent("download");
  await more("Download CSV");
  const download = await pending;
  expect(download.suggestedFilename()).toBe("toronto-application.csv");
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toContain("Currency,CAD");
  expect(csv).toContain("Standard_D4s_v5,4,730,0,400,4800");
  expect(csv).toContain("4 D4s v5");
  await page.reload();
  await verify(4);
  await button(row, "Edit").click();
  await quantity.fill("2");
  await expect(saved).toHaveText("Saved");
  await page.reload();
  await verify(2);

  step("verify accessible controls for matching VM rows");
  await addVm();
  await expect(rows).toHaveCount(2);
  await expect(saved).toHaveText("Saved");
  expect(quotes).toBe(2);
  await checkLabels(page);
  await fits(page);

  step("save pending edits before workspace navigation");
  await title.fill("Toronto final");
  await expect(brand).toHaveAttribute("href", "/");
  await brand.click();
  await expect(page.locator(".topbar .account-menu > button")).toBeVisible();
  await expect(page).toHaveURL(origin + "/");
  await page.goto(path);
  await expect(title).toHaveValue("Toronto final");
}
