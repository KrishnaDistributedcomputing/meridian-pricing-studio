import ExcelJS from "exceljs";
import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function checkProductDemo({page, step, live = false}) {
  const snapshot = JSON.parse(await readFile(new URL("../../src/lib/demo-retail-snapshot.json",import.meta.url),"utf8"));
  let served = snapshot;
  let down = true;
  let lookups = 0;
  page.on("request", req => { if (req.url().endsWith("/api/demo/prices")) lookups++; });
  if (!live) await page.route("**/api/demo/prices",route => {
    if (down) return route.fulfill({status:503,json:{error:"Offline"}});
    if (route.request().method() === "POST") served = {...snapshot, disk:16.75, source:"live"};
    return route.fulfill({json:served});
  });
  step("Public product tour and interactive pricing");
  await page.goto("/demo#calculator");
  const main = page.getByRole("main");
  const button = name => main.getByRole("button",{name,exact:true});
  const next = () => button("Next step").click();
  const pick = (name,n) => main.getByRole("combobox",{name,exact:true}).selectOption(String(n));
  const price = main.locator("[data-demo-total]");
  step("Calculator is primary even before Azure retail is available");
  const full = main.getByLabel("Azure Pricing Calculator workbook");
  await expect(full).toBeVisible();
  await expect(price).toHaveCount(0);
  const upload = async (monthly, upfront, total = monthly + 29, currency = "CAD") => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Your Estimate");
    sheet.addRows([["Currency",currency],["Service type","Region","Description","Estimated monthly cost","Estimated upfront cost"],
      ["Microsoft Fabric","Canada Central","Trial capacity",monthly,upfront],
      ["Support","","Developer",29,0],["Total","","",total,upfront]]);
    await full.setInputFiles({name:"Private.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer:Buffer.from(await book.xlsx.writeBuffer())});
  };
  await upload(200,500);
  const current = main.getByRole("region",{name:"Current estimate",exact:true});
  await button("Use Calculator estimate").click();
  await expect(current).toContainText("CAD 229.00");
  await expect(current).toContainText("CAD 500.00");
  const save = main.getByRole("link", { name: /Open Calculator estimates/ });
  await expect(save).toHaveAttribute("href", "/estimates");
  await expect(save).toHaveAttribute("target", "_blank");
  await upload(220,400,249,"USD");
  await expect(main.getByRole("alert")).toContainText("currencies differ");
  await expect(button("Apply new estimate")).toBeDisabled();
  await button("Discard preview").click();
  await upload(220,400,260);
  await expect(main.getByRole("alert")).toContainText("current estimate is unchanged");
  await expect(current).toContainText("CAD 229.00");
  await upload(220,400);
  await expect(main.getByRole("status")).toContainText("Monthly CAD 20.00");
  await expect(current).toContainText("CAD 229.00");
  await button("Apply new estimate").click();
  await expect(current).toContainText("CAD 249.00");
  await expect(current).toContainText("CAD 400.00");
  const bill = page.waitForEvent("download");
  await button("Download billing CSV").click();
  const contents = await readFile(await(await bill).path(),"utf8");
  expect(contents).toContain("Total,,,249,400");
  expect(contents).not.toMatch(/AVD|retail|https:/i);
  expect(page.url()).not.toMatch(/249|Private/);
  expect(lookups).toBe(0);
  await expect(button("Copy demo link")).toHaveCount(0);
  expect(await main.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await button("Remove estimate").click();
  await button("Try retail example").click();
  step("Separate retail walkthrough and optional VM-only workbook");
  if (!live) {
    await expect(main.getByRole("alert")).toContainText("Azure could not confirm");
    await expect(price).toHaveCount(0);
    down = false;
    await button("Retry Azure prices").click();
  }
  await expect(main.getByText("Step 1 of 10")).toBeVisible({timeout:55000});
  await expect(page).toHaveURL(/\/demo#design$/);
  await next();
  await expect(page).toHaveURL(/\/demo#retail-calculator$/);
  await page.reload();
  await expect(main.getByText("Step 2 of 10")).toBeVisible({timeout:55000});
  const summary = main.locator("summary").filter({hasText:"Compare your Azure Pricing Calculator export"});
  await summary.click();
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Your Estimate");
  sheet.addRows([["Currency","USD"],["Service type","Region","Description","Estimated monthly cost","Estimated upfront cost"],
    ["Virtual Machines","Canada Central","D4s v5",200,0],["Managed Disks","Canada Central","P10",25.85,0],["Total","","",225.85,0]]);
  const original = await price.textContent();
  await main.locator('input[type=file]').setInputFiles({name:"Estimate.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer:Buffer.from(await book.xlsx.writeBuffer())});
  const apply = button("Use workbook monthly total");
  await expect(apply).toBeDisabled();
  await main.getByRole("checkbox",{name:/pay-as-you-go export/}).check();
  await apply.click();
  await expect(main.getByText(/Azure Pricing Calculator export · .*225.85/)).toBeVisible();
  await expect(price).not.toHaveText(original);
  await expect(main.getByRole("combobox",{name:"Application VMs"})).toBeDisabled();
  expect(page.url()).not.toContain("225.85");
  await button("Reset and remove workbook").click();
  await expect(price).toHaveText(original);
  await button("Previous").click();
  await expect(main.getByText("Step 1 of 10")).toBeVisible();
  const first = await price.textContent();
  await button("AI notes").click();
  await expect(main.getByText(/The app requests a summary/)).toBeVisible();
  await next();
  await pick("Application VMs",4);
  await expect(price).not.toHaveText(first);
  await next();
  await main.getByRole("button",{name:/Reserve for one year/}).click();
  await next();
  await pick("Batch requests",50);
  await next();
  await pick("Capacity",64);
  await expect(main.getByText(/2 Pro seats at/)).toBeVisible();
  await next();
  await pick("Peak sessions",70);
  await next();
  await button("Simulate zone 1 outage").click();
  await expect(main.getByRole("status")).toContainText("22 seats short");
  await button("Add 4 spares and rebalance").click();
  await expect(main.getByRole("status")).toContainText("72 seats for 70 sessions");
  await next();
  await pick("Cases resolved",90);
  await next();
  const old = await price.textContent();
  await button("Refresh Azure prices").click();
  await expect(button("Apply Azure rates")).toBeVisible({timeout:55000});
  await expect(price).toHaveText(old);
  await button("Apply Azure rates").click();
  if (!live) await expect(price).not.toHaveText(old);
  await expect(button("Restore original rates")).toBeVisible();
  await next();
  step("Demo quote export, share, recovery and reset");
  await expect(main.getByText("Step 10 of 10")).toBeVisible({timeout:55000});
  await expect(main.getByRole("link", {name:/Open saved estimates/})).toHaveAttribute("href", "/estimates");
  const final = await price.textContent();
  const download = page.waitForEvent("download");
  await button("Download estimate CSV").click();
  const csv = await readFile(await(await download).path(),"utf8");
  expect(csv).toContain('"Full monthly budget","","'+final.replace(/[$,]/g,"")+'"');
  await button("Copy demo link").click();
  const link=await main.getByLabel("Shareable demo link").inputValue();
  expect(link).toContain("/demo#quote?");
  await page.goto(link);
  await page.reload();
  await expect(main.getByText("Step 10 of 10")).toBeVisible({timeout:55000});
  await expect(price).toHaveText(final);
  await button("Previous").click();
  await expect(button("Refresh Azure prices")).toBeVisible();
  await button("Start over").click();
  await expect(main.getByText("Step 1 of 10")).toBeVisible();
  await expect(main.getByText(/Case app ·/)).toBeVisible();
  expect(await main.evaluate(el=>el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await checkCostingDemo({page,step,live});
}

export async function checkCostingDemo({page,step,live=false}) {
  step("Architecture selection, regional rate checks and usage comparison");
  let failOnce=true;
  if(!live){
    await page.route("**/api/cost-models/regions?*",route=>{
      const id=new URL(route.request().url()).searchParams.get("id");
      const gateway=id==="tenant-gateway";
      return route.fulfill({json:{
        id,fetchedAt:new Date().toISOString(),primary:gateway ? {canadaeast:["API Management Standard v2"]} : {},secondary:{},
        checks:{primary:gateway ? ["API Management Standard v2"] : [],secondary:[]},
      }});
    });
    await page.route("**/api/cost-models",route=>{
      if(failOnce){
        failOnce=false;
        return route.fulfill({status:503,json:{error:"Price check interrupted"}});
      }
      const {id,values,region}=route.request().postDataJSON();
      const roles=["API Management Standard v2","GPT-5 mini input (120M)","GPT-5 mini output (30M)",
        "Log Analytics ingestion (50 GB)","Usage exports, Cool LRS 100 GB"];
      const lines=roles.map((role,i)=>({architectureRole:role,role:i===1 ? "Input tokens" : role,
        region,service:role,detail:"Demo quantity",monthly:i===3 ? values[2] : 50,
        commitment:"PAYG",usage:i===3 ? values[2]+" × USD 1" : "1 × USD 50"}));
      const monthly=lines.reduce((sum,line)=>sum+line.monthly,0);
      return route.fulfill({json:{id,quote:{id,values,lines,source:"live",pricedAt:new Date().toISOString(),
        monthly,annual:12*monthly,upfront:0,fingerprint:"fixture"}}});
    });
  }
  await page.goto("/demo#calculator");
  const main=page.getByRole("main");
  const click=name=>main.getByRole("button",{name,exact:true}).click();
  const fits=async()=>expect(await main.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await main.getByRole("link",{name:/Try the costing demo/}).click();
  await expect(main.getByText("Step 1 of 5")).toBeVisible();
  expect(page.url()).toContain("/demo#costing");
  const picker=main.getByRole("combobox",{name:"Architecture",exact:true});
  await expect(picker.locator("option")).toHaveCount(55);
  await expect(picker.locator("optgroup")).toHaveCount(8);
  await picker.selectOption("file-services");
  await expect(main.getByRole("link",{name:/Explore the interactive diagram/})).toHaveAttribute("href","/about?model=file-services#how-it-works");
  await click("ExpressRoute");
  await expect(picker).toHaveValue("expressroute");
  await click("Virtual desktops");
  await expect(picker).toHaveValue("avd");
  await picker.selectOption("tenant-gateway");
  await fits();
  await click("Choose region →");
  await expect(main.getByText(/Filtered using/)).toBeVisible({timeout:60000});
  const region=main.getByRole("combobox",{name:"Azure region",exact:true});
  if(!live) await expect(region.locator('option[value="canadaeast"]')).toHaveCount(0);
  await region.selectOption("northcentralus");
  await fits();
  await click("Set usage →");
  await click("Try this change");
  await fits();
  await click("Calculate and compare →");
  if(!live){
    await expect(main.getByRole("alert")).toContainText("Price check interrupted");
    await expect(main.getByRole("button",{name:"Use your quote →",exact:true})).toBeDisabled();
    await click("Retry pricing");
  }
  const comparison=main.getByRole("region",{name:"Monthly comparison"});
  await expect(comparison).toBeVisible({timeout:95000});
  if(!live) {
    await expect(comparison).toContainText(/USD\s*250\.00/);
    await expect(comparison).toContainText(/USD\s*300\.00/);
    await expect(comparison).toContainText(/\+USD\s*50\.00/);
  }
  await main.locator("details summary").first().click();
  await expect(main.locator("details[open]")).toContainText("northcentralus");
  await fits();
  await click("Use your quote →");
  await fits();
  await expect(main.getByRole("link",{name:"Import Calculator workbook"})).toHaveAttribute("href","/estimates");
  await expect(main.getByRole("link",{name:"Preview Excel in this tab"})).toHaveAttribute("href","/demo#calculator");
  const download=page.waitForEvent("download");
  await click("Download comparison CSV");
  const csv=await readFile(await(await download).path(),"utf8");
  expect(csv).toContain("northcentralus");
  expect(csv).toContain("50,100");
  await click("Open quote editor →");
  const editor=page.getByRole("dialog");
  await expect(editor).toBeVisible({timeout:15000});
  await expect(editor).toContainText("Your settings are restored");
  await expect(editor.getByRole("combobox",{name:"Azure region",exact:true})).toHaveValue("northcentralus");
  expect(page.url()).toContain("model=tenant-gateway&region=northcentralus");
  await page.goto("/demo?model=expressroute&region=westeurope#costing");
  await expect(picker).toHaveValue("expressroute");
  await expect(main.getByRole("link",{name:/View architecture/})).toHaveAttribute("href","/architectures/expressroute?region=westeurope");
  await expect(main.getByRole("link",{name:"Import a Calculator estimate"})).toHaveAttribute("href","/estimates");
  await click("Choose region →");
  await main.getByRole("combobox",{name:"Estimate currency",exact:true}).selectOption("CAD");
  await expect(page).toHaveURL(/model=expressroute&region=westeurope&currency=CAD#costing$/);
  await page.reload();
  await expect(picker).toHaveValue("expressroute");
  await click("Choose region →");
  await expect(main.getByRole("combobox",{name:"Estimate currency",exact:true})).toHaveValue("CAD");
  await expect(region).toHaveValue("westeurope");
  await expect(main.getByText(/Filtered using|Select a region to verify this workload/)).toBeVisible({timeout:60000});
  await page.goto("/demo#calculator");
  await expect(main.getByLabel("Azure Pricing Calculator workbook")).toBeVisible();
}
