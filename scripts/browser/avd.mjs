import { expect } from "@playwright/test";
import { checkMotion } from "./flow.mjs";

export async function checkAvd({page, step}) {
  step("AVD fallback and architecture");
  // No public pricing dependency. Exercise the dated Canadian guide and a failed lookup.
  await page.route("**/api/avd", route => route.fulfill({status:503, json:{error:"Offline test"}}));
  await page.goto("/avd");
  await expect(page.locator(".brand strong")).toHaveText("Beta");
  await expect(page.locator(".brand small")).toHaveText("Cost Management & Governance");
  const button = name => page.getByRole("button", {name, exact:true});
  const budget = page.locator("#avd-budget");
  await expect(page.getByText(/Azure rates are unavailable/)).toBeVisible();
  await expect(budget).toContainText("9,379.95");
  const identity = page.locator("#avd-identity");
  await checkMotion(identity.locator("[data-flow-from]"));
  for (const [key, title] of [["ad","Directory source"],["sync","On-premises AD sync"],["entra","Cloud identity"],["policy","Sign-in protection"],["grant","Desktop access"]]) {
    const node = identity.locator('[data-identity="' + key + '"]');
    await node.press("Enter");
    await expect(node).toHaveAttribute("aria-expanded", "true");
    await expect(identity.locator('[aria-live="polite"]')).toContainText(title);
    await expect(identity.getByRole("link",{name:"Identity & security costs"})).toHaveAttribute("href","#avd-allowance-security");
    await node.press("Enter");
  }
  const traces = page.getByRole("group", {name:"Trace an AVD path"}).getByRole("button");
  await expect(traces).toHaveCount(6);
  for (const path of await traces.all()) {
    await path.click();
    await expect(path).toHaveAttribute("aria-pressed","true");
    const trace = page.getByRole("group", {name:"Select a component for configuration, checks and cost inputs"});
    await checkMotion(trace.locator("[data-flow-from]"));
    if (await path.textContent() === "Identity sync") {
      const identity = ["site", "sync", "entra", "staffGroup", "appGroup", "workspace"];
      expect(await trace.locator("[data-flow-from]").evaluateAll(links =>
        links.map(link => [link.dataset.flowFrom, link.dataset.flowTo])))
        .toEqual(identity.slice(1).map((to, i) => [identity[i], to]));
      for (const [i, key] of identity.entries()) {
        await expect(trace.locator('[data-topology-part="' + key + '"] b')).toHaveText(new RegExp("^" + (i + 1) + " · "));
      }
      await expect(trace.locator('[data-topology-part="commercial"]')).toHaveAttribute("data-active", "false");
    }
  }
  const nodes = page.locator("button[data-topology-part]");
  await expect(nodes).toHaveCount(20);
  for (const node of await nodes.all()) {
    await node.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const part = await node.getAttribute("data-topology-part");
    if (part === "sync") await expect(dialog).toContainText("outbound HTTPS on TCP 443");
    if (part === "appGroup") await expect(dialog).toContainText("Desktop Virtualization User");
    const target = await dialog.getByRole("link", {name:"View cost input"}).getAttribute("href");
    expect(target).toMatch(/^#avd-/);
    await expect(page.locator(target)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(node).toBeFocused();
  }
  step("AVD field guidance, host schedule and access limits");
  const fields = page.locator("[data-avd-field] select");
  await expect(fields).toHaveCount(31);
  for (const field of await fields.all()) {
    await expect(field).toHaveAccessibleName(/\S/);
    await expect(field).toHaveAccessibleDescription(/\S/);
    await expect(field.locator('option[value="custom"]')).toHaveCount(1);
  }
  const poolField = (side, key) => page.locator(`[data-pool="${side}"] [data-avd-field="${key}"] select`);
  const restore = button("Restore guide example");
  const help = page.locator("#avd-pools").getByRole("checkbox", {name:"Show help and examples"});
  const example = page.locator('[data-pool="internal"] [data-avd-field="density"]').getByText(/70 sessions at 8/);
  await expect(example).toBeVisible();
  await help.uncheck();
  await expect(example).toBeHidden();
  await help.check();
  await expect(example).toBeVisible();
  await poolField("internal", "users").selectOption("0");
  await expect(poolField("internal", "business")).toBeHidden();
  await expect(poolField("external", "business")).toBeVisible();
  await expect(budget).toContainText("4,991.85");
  await restore.click();
  await poolField("internal", "business").selectOption("176");
  await poolField("internal", "peak").selectOption("50");
  // Eight hosts for 176 hours plus one for the remaining 554 hours.
  await expect(page.locator('[data-pool="internal"]')).toContainText("1,962 VM-hours");
  await expect(poolField("external", "business")).toHaveValue("220");
  await expect(budget).toContainText("8,799.50");
  await restore.click();
  await poolField("external", "active").selectOption("50");
  for (const key of ["peak", "desktops"]) {
    const field = poolField("external", key);
    await expect(field).toHaveValue("50");
    expect(await field.locator("option").evaluateAll(options =>
      options.some(option => Number(option.value) > 50 && !option.disabled))).toBe(false);
  }
  await poolField("external", "desktops").selectOption("25");
  // 25 desktop and 25 RemoteApp customers, each charged once.
  await expect(budget).toContainText("8,152.51");
  await poolField("external", "active").selectOption("custom");
  const active = page.locator('[data-avd-field="active"] input');
  await active.fill("");
  await active.pressSequentially("60");
  await expect(active).toHaveValue("60");
  await expect(page.locator('[data-pool="external"]')).toContainText("25 desktops");
  await active.blur();
  await active.fill("");
  await active.pressSequentially("101");
  await expect(active).toHaveAttribute("aria-invalid", "true");
  await active.blur();
  await expect(active).toHaveValue("60");
  // A temporary match with the first digit must not reclassify everyone as desktop users.
  await poolField("external", "desktops").selectOption("custom");
  const desktops = page.locator('[data-avd-field="desktops"] input');
  await desktops.fill("6");
  await active.fill("");
  await active.pressSequentially("65");
  await expect(desktops).toHaveValue("6");
  await expect(page.locator('[data-pool="external"]')).toContainText("59 RemoteApp only");
  await restore.click();
  await expect(poolField("external", "desktops")).toHaveValue("100");
  await expect(budget).toContainText("9,379.95");

  step("AVD zone impact and shared audit costs");
  const recovery = page.locator("#avd-recovery");
  await expect(recovery).toContainText("22 seats short");
  await button("Set internal spares to 5").click();
  await expect(recovery).toContainText("72 seats for 70 peak sessions");
  await expect(page.getByLabel("Peak spare hosts").first()).toHaveValue("5");
  await restore.click();
  const audit = page.locator("#avd-allowance-audit");
  await audit.selectOption("150");
  await expect(budget).toContainText("9,552.45");
  await expect(page.locator("#avd-control-costs")).toContainText("862.50");
  await audit.selectOption("custom");
  const amount = page.locator('[data-avd-field="audit"]').getByRole("spinbutton");
  await expect(amount).toHaveAccessibleName(/\S/);
  await expect(amount).toHaveAccessibleDescription(/\S/);
  await amount.fill("-1");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(budget).toContainText("9,552.45");
  await amount.fill("150.01");
  await expect(budget).toContainText("9,552.46");
  for (const [label, table] of [["Admin changes","AzureActivity"],["Service errors","WVDErrors"],["Connections","WVDConnections"]]) {
    await button(label).click();
    await expect(page.locator("#avd-audit code")).toContainText(table);
  }
  await button("Clear extras").click();
  await expect(audit).toHaveValue("0");
  await expect(budget).toContainText("9,379.95");
  step("AVD tab recovery and shareable settings");
  await poolField("internal", "business").selectOption("176");
  await audit.selectOption("custom");
  await amount.fill("150.01");
  // Simulate a blocked clipboard. The fallback URL must work without the tab draft.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {value:undefined}));
  await button("Copy settings link").click();
  const link = await page.getByLabel("AVD settings link").inputValue();
  expect(new URL(link).search).toBe("?region=canadacentral");
  expect(new URL(link).hash).toMatch(/^#avd=1,/);
  await page.reload();
  await expect(page.getByText(/Restored AVD settings/)).toBeVisible();
  await expect(amount).toHaveValue("150.01");
  await restore.click();
  await expect(audit).toHaveValue("0");
  await page.goto(link);
  await expect(page.getByText(/Opened shared AVD settings/)).toBeVisible();
  await expect(poolField("internal", "business")).toHaveValue("176");
  await expect(amount).toHaveValue("150.01");
  await page.getByRole("link", {name:"Host pools", exact:true}).click();
  await expect(page).toHaveURL(/#avd-pools$/);
  await page.goto(link + ",invalid");
  await expect(page.getByText(/AVD settings link is invalid/)).toBeVisible();
  await expect(amount).toHaveValue("150.01");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}
