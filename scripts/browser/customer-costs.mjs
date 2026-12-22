import { expect } from "@playwright/test";

// Reuse the signed-in import fixture. Return both customers even after filtering
// to verify the UI never mixes uploads, linked sheets or legacy named sheets.
export async function checkCustomerCosts({ page, origin, step }) {
  const customer = (key, name) => ({
    id: "cus_" + key.repeat(24), name, status: "active", currency: "USD",
    agreement: "payg", discountPct: 0, supportPlan: "basic", region: "eastus",
  });
  const first = customer("a", "Northwind");
  const second = customer("b", "Contoso");
  const updatedAt = "2026-06-01T12:00:00.000Z";
  const sheet = (id, clientId, clientName, monthly) => ({
    id, name: id, clientId, clientName, monthly, annual: monthly * 12, upfront: 0,
    tco3y: monthly * 36, currency: "USD", items: 1, unpricedCount: 0,
    projectName: "", region: "eastus", updatedAt,
  });
  const upload = (id, name, monthlyTotal) => ({
    id, name: id, customer: name, project: "", category: "Compute", updatedAt,
    currency: monthlyTotal === null ? "" : "USD", monthlyTotal, upfrontTotal: null,
    currentVersion: 1, workbookSnapshot: true, refreshable: false,
  });
  const responses = {
    "/api/customers": { customers: [first, second], canManage: true },
    "/api/sheets": { sheets: [
      sheet("linked", first.id, "Former name", 222),
      sheet("named", null, " northwind ", 30),
      sheet("other", second.id, first.name, 99),
      sheet("unassigned", null, "", 40),
    ] },
    "/api/estimates": { estimates: [
      upload("export-a", first.name, "111.00"), upload("private", first.name, null),
      upload("export-b", second.name, "77.00"), upload("untagged", "", "12.00"),
    ] },
  };
  const matches = url => url.origin === new URL(origin).origin && Object.hasOwn(responses, url.pathname)
    && (url.pathname !== "/api/estimates" || url.searchParams.get("tab") === "all");
  const reply = route => route.request().method() === "GET"
    ? route.fulfill({ json: responses[new URL(route.request().url()).pathname] }) : route.fallback();
  await page.route(matches, reply);
  try {
    step("customer overview separates workbook costs from customer sheets");
    await page.goto("/overview?customer=" + first.id);
    const view = page.locator(".overview-page");
    const picker = view.getByRole("combobox", { name: "Customer", exact: true });
    const link = path => view.locator(`a[href^="${path}"]`);
    await expect(picker).toHaveValue(first.id);
    for (const name of ["Uploaded costs", "Customer sheets"]) {
      await expect(view.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
    }
    await expect(view.locator(".kpi-grid, .lifecycle")).toHaveCount(0);
    for (const path of ["/estimates/export-a", "/estimates/private", "/s/linked", "/s/named"]) {
      await expect(link(path).first()).toBeVisible();
    }
    for (const path of ["/estimates/export-b", "/estimates/untagged", "/s/other", "/s/unassigned"]) {
      await expect(link(path)).toHaveCount(0);
    }
    await expect(view).toContainText("Prices hidden");
    await expect(view).toContainText("111.00");
    await expect(view).toContainText("222.00");
    await expect(view).not.toContainText(/(?:333|363)\.00|Monthly run rate/i);
    expect(await view.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    step("switch customers and prefill a new calculator upload");
    await picker.selectOption(second.id);
    await expect(link("/estimates/export-b").first()).toBeVisible();
    await expect(link("/s/other").first()).toBeVisible();
    await expect(link("/s/linked")).toHaveCount(0);
    await expect(link("/s/named")).toHaveCount(0);
    await expect(link("/estimates/export-a")).toHaveCount(0);
    await expect(view).not.toContainText("Prices hidden");
    await view.getByRole("button", { name: "Upload calculator export" }).click();
    const dialog = page.getByRole("dialog", { name: "Upload a calculator export" });
    await expect(dialog.getByLabel("Customer", { exact: true })).toHaveValue(second.name);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    step("show unassigned costs and sheets under all customers");
    await picker.selectOption("all");
    await expect(link("/estimates/untagged").first()).toBeVisible();
    await expect(link("/s/unassigned").first()).toBeVisible();
  } finally {
    await page.unroute(matches, reply);
  }
}
