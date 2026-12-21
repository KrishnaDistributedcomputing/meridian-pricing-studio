import { expect } from "@playwright/test";
import { checkMotion } from "./flow.mjs";

// Reuse the isolated editor account. The public site and customer workspaces
// never receive test designs, credentials or quotes.
export async function checkCanvas({page,step}) {
  const button = name => page.getByRole("button",{name,exact:true});
  const dialog = page.getByRole("dialog");
  const commit = name => dialog.getByRole("button",{name,exact:true}).click();
  const editor = page.getByRole("region",{name:"Architecture editor"});
  const count = n => expect(editor.locator("[data-box-id]")).toHaveCount(n);
  const links = n => expect(editor.locator("[data-connection]")).toHaveCount(n);
  step("canvas retail and networking palette");
  await page.route("**/api/auth/session", async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.user.displayPreferences = {currency:"CAD"};
    await route.fulfill({response,json});
  });
  await page.goto("/calculator");
  await button("Explore retail prices").click();
  step("calculator field guidance and custom values");
  const settings = page.getByRole("group", { name: "Estimate settings", exact: true });
  const currency = settings.getByRole("combobox", {name:"Currency"});
  await expect(currency).toHaveValue("CAD");
  await currency.selectOption("EUR");
  const pricing = settings.getByRole("combobox", { name: / pricing$/ });
  await pricing.selectOption("custom");
  const discount = settings.getByRole("combobox", {name:"PAYG discount (%)"});
  await discount.selectOption("15");
  await expect(settings.getByRole("checkbox",{name:"Also discount commitments"})).toBeVisible();
  await discount.selectOption("custom");
  const custom = settings.getByRole("spinbutton");
  await custom.fill("50.01");
  await expect(settings.getByRole("alert")).toBeVisible();
  await custom.fill("12.25");
  await expect(settings.getByRole("alert")).toHaveCount(0);
  await pricing.selectOption("");

  const form = page.locator("form[data-cost-section]").filter({hasText:"Configure a new line"});
  for (const service of ["Azure SQL Database","Blob Storage","Azure Kubernetes Service","App Service",
    "Log Analytics","Bandwidth","Other Azure service","Virtual Machines","Managed Disks"]) {
    await button(service).click();
    const qty = form.getByRole("combobox",{name:/^Quantity ·/});
    await expect(qty).toHaveAccessibleDescription(/Example/);
    await expect(qty).toHaveValue("1");
    if (service === "Log Analytics") {
      const daily = form.getByRole("combobox",{name:"GB per workspace / day"});
      await daily.selectOption("0.5");
      await daily.selectOption("custom");
      const amount = form.getByRole("spinbutton");
      await amount.fill("3.25");
      await expect(amount).toHaveValue("3.25");
      await expect(amount).toHaveAccessibleDescription(/Example/);
    }
    if (service === "Virtual Machines") {
      const schedule = form.getByRole("combobox",{name:"Hours per month"});
      await schedule.selectOption("176");
      await expect(schedule).toHaveValue("176");
      await qty.selectOption("2");
      await expect(form.getByRole("combobox",{name:"VM size"})).toHaveAccessibleDescription(/Example/);
      const help = form.getByRole("checkbox",{name:"Show help and examples"});
      await help.uncheck();
      await expect(form.locator("[data-cost-help]").first()).toBeHidden();
      await help.check();
      await expect(form.locator("[data-cost-help]").first()).toBeVisible();
    }
    if (service === "Virtual Machines" || service === "Managed Disks") await button("Add to estimate").click();
    else await form.getByRole("button",{name:"Cancel"}).click();
  }
  await count(2);
  step("canvas network and subnet");
  await button("Add Virtual network (VNet)").click();
  await dialog.getByLabel("VNet name").fill("vnet-web");
  await dialog.getByLabel("Azure region").selectOption("uksouth");
  await dialog.getByRole("combobox",{name:"IPv4 address range (CIDR) presets"}).selectOption("10.0.0.0/20");
  await expect(dialog.getByRole("textbox",{name:"IPv4 address range (CIDR)"})).toHaveValue("10.0.0.0/20");
  await commit("Add VNet");
  await button("Add subnet to vnet-web").click();
  await dialog.getByLabel("Subnet name").fill("snet-app");
  await dialog.getByRole("combobox",{name:"IPv4 address range (CIDR) presets"}).selectOption("10.0.0.0/26");
  await expect(dialog).toContainText("59 assignable IPv4 addresses");
  await commit("Add subnet");
  await count(4);
  await expect(editor.locator("[data-membership]")).toHaveCount(1);
  step("canvas directed links and keyboard positioning");
  await button("Link boxes").click();
  await button("Connect from line 1").click();
  await button("Connect to line 2").click();
  await button("Connect subnet snet-app").click();
  await button("Connect to line 1").click();
  await links(2);
  await button("Move subnet snet-app").press("ArrowRight");
  const subnet = editor.locator('article[data-kind="subnet"]');
  const position = await subnet.evaluate(el=>el.style.left);
  step("canvas save and reopen");
  await button("Save").click();
  await dialog.getByLabel("Canvas name").fill("Test design");
  await commit("Save canvas");
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await page.route("**/api/calculator/quote", route => {
    const {currency,drafts} = route.request().postDataJSON();
    return route.fulfill({json:{results:drafts.map(draft => ({quote:{
      currency, fetchedAt:new Date().toISOString(), source:"live",
      parts:[draft.service === "vm" ? {label:"Compute", payg:100 * draft.quantity, flexible:true, ri1:70 * draft.quantity}
        : {label:"Disk", payg:20}]
    }}))}});
  });
  await button("Open canvas").click();
  await commit("Open Test design");
  await count(4);
  await links(2);
  await expect(subnet).toContainText("UK South");
  await expect(currency).toHaveValue("EUR");
  await checkMotion(editor.locator("[data-connection]"));
  const ids = await editor.locator("[data-box-id]").evaluateAll(nodes => nodes.map(node => node.dataset.boxId));
  const subnetId = await subnet.getAttribute("data-box-id");
  const directions = await editor.locator("[data-connection]").evaluateAll(groups =>
    groups.map(g => [g.dataset.flowFrom, g.dataset.flowTo]));
  expect(directions).toEqual(expect.arrayContaining([[ids[0], ids[1]], [subnetId, ids[0]]]));
  expect(await subnet.evaluate(el=>el.style.left)).toBe(position);
  step("canvas undo and revision");
  await button("Remove subnet snet-app").click();
  await count(3);
  await links(1);
  await button("Undo").click();
  await links(2);
  await button("Remove connection from line 1 to line 2").click();
  await links(1);
  await button("Save").click();
  await commit("Save changes");
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText(/Saved privately.*revision 2/).first()).toBeVisible();
  step("canvas save is distinct from a workbook export");
  await button("Compare costs").click();
  step("selected term survives editing and produces an isolated customer quote");
  const reservation = page.getByRole("button",{name:/1-yr reserved/});
  await reservation.click();
  await button("Edit line 1").click();
  await page.getByRole("combobox",{name:/^Quantity ·/}).selectOption("3");
  await button("Save changes").click();
  await expect(reservation).toHaveAttribute("aria-pressed","true");
  await expect(reservation).toContainText("230.00");
  await button("Create costing sheet").click();
  const [quote] = await Promise.all([page.waitForEvent("download"),button("Download quote").click()]);
  expect(quote.suggestedFilename()).toContain("EUR-quote-ri-1.xlsx");
  expect(await quote.failure()).toBeNull();
  await expect(button("Download Excel")).toBeVisible();
  await expect(page.getByText(/Download started/)).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1)).toBe(true);
}
