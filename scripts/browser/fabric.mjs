import { expect } from "@playwright/test";

export async function checkFabric({ page, step }) {
  step("Fabric cost guidance and allowed ranges");
  const rates = {
    region: "canadacentral", source: "live", pricedAt: "2026-05-14T12:00:00Z",
    payg: 0.2, ri1: 960, ri3: 2520, spark: 0.2, cache: 0.24,
    hot: 0.025, cool: 0.0138, cold: 0.005, hotDr: 0.045, coolDr: 0.041, coldDr: 0.0095,
  };
  await page.route("**/api/fabric?region=canadacentral", route => route.fulfill({ json: { rates } }));
  await page.goto("/fabric");
  const field = name => page.getByRole("combobox", { name, exact: true });
  const number = key => page.locator("#fabric-input-"+key);
  const monthly = page.locator("[data-monthly]");
  const price = async expected => {
    await expect(monthly).toBeVisible();
    expect(Number(await monthly.getAttribute("data-monthly"))).toBeCloseTo(expected, 6);
  };
  const pilot = 4 * 176 * rates.payg + 500 * rates.hot + 10 * 14;
  await price(pilot);
  step("Compare working currencies without relabeling the original estimate");
  await page.route("**/api/prices/display-fx?*", route => {
    const to = new URL(route.request().url()).searchParams.get("to");
    return to === "JPY" ? route.fulfill({status:503, json:{error:"Unavailable"}}) :
      route.fulfill({json:{from:"USD",to,rate:1.4,fetchedAt:"2026-12-21T00:00:00Z"}});
  });
  const review = page.locator("#budget details").filter({hasText:"Compare in "});
  await review.locator("summary").click();
  await expect(review.getByRole("row").nth(1)).toContainText("CAD " + (pilot * 1.4).toFixed(2));
  await review.locator("select").selectOption("JPY");
  await expect(review.getByRole("alert")).toBeVisible();
  await expect(review.getByRole("table")).toHaveCount(0);
  await price(pilot);
  await page.locator("#budget summary").filter({hasText:"Compare in JPY"}).click();
  const inputs = page.locator("fieldset select");
  await expect(inputs).toHaveCount(16);
  for (const control of await inputs.all()) {
    await expect(control).toHaveAccessibleName(/\S/);
    await expect(control).toHaveAccessibleDescription(/Example/);
  }
  await expect(page.locator("fieldset option[value=custom]")).toHaveCount(12);
  const help = page.getByRole("checkbox", {name:"Show help and examples"});
  const example = page.locator("[data-cost-help]").filter({hasText:"176 hours"}).first();
  await expect(example).toBeVisible();
  await help.uncheck();
  await expect(example).toBeHidden();
  await help.check();
  await number("hours").selectOption("custom");
  const hours = page.getByRole("spinbutton", {name:/Active hours/});
  await hours.fill("745");
  await expect(monthly).toHaveCount(0);
  await hours.fill("180");
  await number("spark").selectOption("20");
  await number("extra").selectOption("custom");
  await page.getByRole("spinbutton", {name:/External budget/}).fill("12.34");
  await price(4 * 180 * rates.payg + 500 * rates.hot + 10 * 14 + 20 * rates.spark + 12.34);

  step("Fabric access, recovery and reservation pricing");
  await page.getByRole("button", {name:"Reset",exact:true}).click();
  await expect(number("hours")).toHaveValue("176");
  await price(pilot);
  await number("pro").selectOption("0");
  await price(pilot - 10 * 14);
  const save = page.getByRole("button", {name:"Save quote", exact:true});
  const csv = page.getByRole("button", {name:"Download CSV", exact:true});
  await expect(page.getByText("Subtotal excludes 10 unpriced Pro seats", {exact:true})).toBeVisible();
  await expect(page.locator("#budget")).toContainText("Monthly subtotal");
  await expect(page.locator("#budget")).toContainText("Annual subtotal");
  await expect(save).toBeDisabled();
  await expect(csv).toBeDisabled();
  await expect(save).toHaveAccessibleDescription(/unpriced Power BI Pro seats/);
  await expect(page.getByRole("button", {name:"Create read-only link"})).toHaveCount(0);
  await number("pro").selectOption("14");
  await expect(save).toBeEnabled();
  await expect(csv).toBeEnabled();
  await price(pilot);
  await number("coveredViewers").selectOption("3");
  await number("coveredAuthors").selectOption("2");
  await price(pilot - 5 * 14);
  await number("authors").selectOption("1");
  await expect(monthly).toHaveCount(0);
  await expect(number("coveredAuthors").locator('option[value="2"]')).toHaveCount(0);
  await number("coveredAuthors").selectOption("1");
  await price(pilot - 5 * 14);
  await field("Capacity SKU").selectOption("64");
  await field("Purchase option").selectOption("ri-1");
  await number("hours").selectOption("0");
  await number("cache").selectOption("50");
  await field("OneLake disaster recovery").selectOption("paired");
  await price(64 * rates.ri1 / 12 + 500 * rates.hotDr + 50 * rates.cache);
  const observations = page.locator("#fabric-recovery input");
  await expect(observations).toHaveCount(2);
  for (const input of await observations.all()) {
    await expect(input).toHaveValue("");
    await expect(input).toHaveAccessibleDescription(/Example/);
  }
  await expect(page.getByRole("textbox",{ name:"Quote name" })).toHaveAccessibleDescription(/Example/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}
