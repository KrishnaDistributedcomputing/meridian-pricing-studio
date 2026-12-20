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
  await page.goto("/calculator");
  await button("Explore retail prices").click();
  for (const service of ["Virtual Machines","Managed Disks"]) {
    await button(service).click();
    await button("Add to estimate").click();
  }
  await count(2);
  step("canvas network and subnet");
  await button("Add Virtual network (VNet)").click();
  await dialog.getByLabel("VNet name").fill("vnet-web");
  await dialog.getByLabel("Azure region").selectOption("uksouth");
  await commit("Add VNet");
  await button("Add subnet to vnet-web").click();
  await dialog.getByLabel("Subnet name").fill("snet-app");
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
  await button("Open canvas").click();
  await commit("Open Test design");
  await count(4);
  await links(2);
  await expect(subnet).toContainText("UK South");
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
  await button("Create costing sheet").click();
  await expect(button("Download Excel")).toBeVisible();
  await expect(page.getByText(/Download started/)).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1)).toBe(true);
}
