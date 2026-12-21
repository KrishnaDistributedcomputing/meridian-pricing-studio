import { expect } from "@playwright/test";

export async function checkCatalog({page, step}) {
  step("Azure Local service navigation");
  const lookups = [];
  const products = Array.from({length: 27}, (_,i) => "Product " + (i + 1));
  await page.route("**/api/catalog/products?*", route => route.fulfill({json: {products}}));
  await page.route("**/api/catalog/rates?*", route => {
    const params = new URL(route.request().url()).searchParams;
    lookups.push(params);
    const region = params.get("region");
    const product = params.get("product");
    const items = region === "global" ? (product ? [product] : products.slice(0,8)).map(productName => ({
      productName, skuName: "Standard", meterName: "Core", retailPrice: 0.125, unitOfMeasure: "1/Day",
      currencyCode: params.get("currency"), serviceName: params.get("service"), armSkuName: "",
    })) : [];
    return route.fulfill({json: {items, regions: [], global: !items.length}});
  });
  await page.goto("/pricing-by-service?service=Azure+Local&region=all&currency=USD");
  const detail = page.locator(".catalog-detail");
  const directory = page.getByRole("navigation", {name:"Azure services"});
  const phone = page.viewportSize().width <= 900;
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll(".main, .catalog-detail, .catalog-list")].every(el => el.scrollWidth <= el.clientWidth + 1))).toBeTruthy();
  await expect(detail.getByRole("heading", {name:"Azure Local", exact:true})).toBeVisible();
  if (!phone) await expect(directory.locator('[aria-current="true"]')).toHaveText("Azure Local");
  const locations = detail.getByRole("searchbox", {name:"Find a region"});
  await locations.fill("unknown-location");
  await expect(detail.getByText(/No matching regions/)).toBeVisible();
  await locations.fill("eastus");
  await expect(detail.getByRole("button", {name:"East US",exact:true})).toBeVisible();
  expect(lookups).toHaveLength(0);
  await locations.press("Enter");
  await expect(page).toHaveURL(/region=eastus/);
  await detail.getByRole("button", {name:"View Global prices"}).click();
  await expect(page).toHaveURL(/region=global/);
  const rates = detail.locator(".catalog-rate-price");
  await expect(rates).toHaveCount(8);
  await detail.locator(".catalog-products select").selectOption("Product 27");
  await expect(rates).toHaveCount(1);
  expect(lookups.at(-1).get("product")).toBe("Product 27");
  const beforeCurrency = lookups.length;
  await detail.locator(".catalog-market .narrow select").selectOption("CAD");
  await expect(rates).toHaveText(/CAD/);
  expect(lookups).toHaveLength(beforeCurrency + 1);
  expect(lookups.at(-1).get("currency")).toBe("CAD");
  expect(lookups.at(-1).get("product")).toBe("Product 27");
  await fits();

  step("Choose another Azure service and return");
  if (phone) await detail.getByRole("button", {name:/Change service/}).click();
  const service = directory.getByRole("searchbox",{name:"Find a service"});
  await service.fill("not-an-azure-service");
  await expect(directory.getByText(/No matching services/)).toBeVisible();
  await directory.getByRole("button",{name:"Clear filters"}).click();
  await expect(service).toBeFocused();
  await service.fill("Azure Firewall");
  await expect(directory.getByRole("button", {name:"Azure Firewall",exact:true})).toBeVisible();
  await fits();
  await directory.getByRole("button", {name:"Azure Firewall",exact:true}).click();
  await expect(page).toHaveURL(/service=Azure\+Firewall&region=global&currency=CAD/);
  await expect(detail.getByRole("heading",{name:"Azure Firewall",exact:true})).toBeVisible();
  await page.goBack();
  if (phone) {
    await expect(service).toBeVisible();
    await page.goBack();
  }
  await expect(detail.getByRole("heading", {name:"Azure Local",exact:true})).toBeVisible();
  await fits();
}
