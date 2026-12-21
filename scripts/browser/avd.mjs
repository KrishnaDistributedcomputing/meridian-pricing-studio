import { expect } from "@playwright/test";
import { checkMotion } from "./flow.mjs";

export async function checkAvd({page, step}) {
  step("AVD fallback and architecture");
  // No public pricing dependency. Exercise the dated Canadian guide and a failed lookup.
  await page.route("**/api/avd", route => route.fulfill({status:503, json:{error:"Offline test"}}));
  await page.goto("/avd");
  await expect(page.locator(".brand strong")).toHaveText("Beta");
  await expect(page.locator(".brand small")).toHaveText("Work in process");
  const button = name => page.getByRole("button", {name, exact:true});
  await expect(page.getByText(/Azure rates are unavailable/)).toBeVisible();
  await expect(page.locator("#avd-budget")).toContainText("9,379.95");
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
  step("AVD zone impact and shared audit costs");
  const recovery = page.locator("#avd-recovery");
  await expect(recovery).toContainText("22 seats short");
  await button("Set internal spares to 5").click();
  await expect(recovery).toContainText("72 seats for 70 peak sessions");
  await expect(page.getByLabel("Peak spare hosts").first()).toHaveValue("5");
  await button("Restore guide example").click();
  await page.locator("#avd-allowance-audit").fill("150");
  await expect(page.locator("#avd-budget")).toContainText("9,552.45");
  await expect(page.locator("#avd-control-costs")).toContainText("862.50");
  for (const [label, table] of [["Admin changes","AzureActivity"],["Service errors","WVDErrors"],["Connections","WVDConnections"]]) {
    await button(label).click();
    await expect(page.locator("#avd-audit code")).toContainText(table);
  }
  await button("Clear extras").click();
  await expect(page.locator("#avd-budget")).toContainText("9,379.95");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}
