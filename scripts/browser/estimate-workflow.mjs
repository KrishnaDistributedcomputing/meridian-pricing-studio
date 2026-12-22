import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function checkEstimateWorkflow({page, step}) {
  const fits = async () => expect(await page.evaluate(() =>
    Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1);
  const click = async name => page.getByRole("button",{name,exact:true}).click();
  const view = async name => page.getByRole("radio",{name,exact:true}).click();
  step("New estimate • service selection and handoff");
  await page.route("**/api/prices/quote",async route=>{
    const {currency,drafts:[draft]} = route.request().postDataJSON();
    const key = draft.serviceName === "Key Vault";
    if(currency!=="CAD" || draft.region!=="canadaeast" ||
      (!key && draft.serviceName!=="Log Analytics") || draft.usage!==(key ? 7 : 50)) {
      return route.fulfill({ status:400, json:{error:"Unexpected configuration"} });
    }
    const line = {
      ...draft, id:key ? "aa0000000022":"aa0000000011", spec:draft.meterName,
      sku:key ? "Standard":null, hybridBenefit:null, notes:"", components:[],
      prices:{standard:{unit:"month",usage:draft.usage,payg:key ? 0.5 : 2}},
      priceSource:"snapshot", pricedCurrency:currency, pricedAt:"2026-12-21T12:00:00Z",
      draft, model:"payg", riBilling:"monthly",
    };
    await route.fulfill({ json:{lines:[line],warnings:[],unitsPerUsd:1.4,fxSource:"live"} });
  });
  await page.goto("/studio?region=canadaeast&currency=CAD");
  const workflow = page.getByRole("region",{name:"How Azure costing works"});
  await expect(workflow.getByRole("listitem")).toHaveCount(3);
  await expect(workflow.getByRole("link",{name:/Azure Pricing Calculator/})).toHaveAttribute("href","https://azure.microsoft.com/pricing/calculator/");
  await expect(workflow.getByRole("link",{name:"Upload Excel"})).toHaveAttribute("href","/estimates");
  await fits();
  await click("Choose Azure services");
  const chooser = page.getByRole("dialog",{name:"Choose Azure services"});
  await expect(chooser.getByLabel("Estimate region")).toHaveValue("canadaeast");
  await expect(chooser.getByLabel("Estimate currency")).toHaveValue("CAD");
  await chooser.getByRole("button",{name:/^Log Analytics/}).click();
  await click("Add ingestion");
  await expect(page).toHaveURL(/\/s\/[^/]+$/);
  const savedId = new URL(page.url()).pathname.split("/").pop();
  step("SKU checklist and planning totals");
  await view("SKU checklist");
  const panel = page.locator("#calculator-handoff");
  await expect(panel).toContainText("Log Analytics");
  await expect(panel).toContainText("Canada East");
  await expect(panel).toContainText("CAD 100.00");
  await expect(panel.getByRole("link",{name:"Import calculator export"})).toHaveAttribute("href","/estimates");
  await fits();
  const downloading=page.waitForEvent("download");
  await click("Download checklist CSV");
  const csv=await readFile(await (await downloading).path(),"utf8");
  expect(csv).toContain("Analytics Logs Data Ingestion");
  expect(csv).toContain("CAD");
  await panel.getByRole("button",{name:"Generate diagram"}).click();
  await expect(page.locator("[data-quote-node]")).toHaveCount(1);
  step("Diagram from selected quote and opt-in supporting costs");
  await page.goto("/studio");
  const selection=page.getByRole("combobox",{name:"Architecture to diagram"});
  await selection.selectOption("quote:"+savedId);
  await click("Generate diagram");
  const nodes=page.locator("[data-quote-node]");
  await expect(nodes).toHaveCount(1);
  await expect(page.getByRole("button",{name:"Add and price Log Analytics",exact:true})).toHaveCount(0);
  await nodes.first().click();
  await expect(page.locator("[data-quote-details]")).toContainText("Analytics Logs Data Ingestion");
  await page.getByRole("spinbutton",{name:/Key Vault/}).fill("7");
  await click("Add and price Key Vault");
  await expect(nodes).toHaveCount(2);
  await expect(page.locator("[data-quote-total]")).toContainText("CAD 103.50");
  await expect(page.getByRole("button",{name:"Add and price Key Vault",exact:true})).toHaveCount(0);
  await expect(page.locator(".sheet-actions [role=status]")).toContainText("Saved");
  await fits();
  await page.reload();
  await expect(nodes).toHaveCount(2);
  await view("SKU checklist");
  await expect(panel).toContainText("Standard");
  await expect(panel).toContainText("CAD 103.50");
  await fits();
}
