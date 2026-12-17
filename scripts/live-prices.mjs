const base = "https://prices.azure.com/api/retail/prices";

async function pull(currency, region, sku) {
  const url = new URL(base);
  url.searchParams.set("api-version", "2023-01-01-preview");
  url.searchParams.set("currencyCode", currency);
  url.searchParams.set("meterRegion", "'primary'");
  url.searchParams.set("$filter", `serviceName eq 'Virtual Machines' and armRegionName eq '${region}' and armSkuName eq '${sku}' and priceType eq 'Consumption'`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${currency} ${region} returned ${response.status}`);
  const body = await response.json();
  const items = body.Items ?? [];
  const linux = items.find((item) => item.type === "Consumption" && !/windows|spot|low priority/i.test(`${item.productName} ${item.skuName}`));
  if (!linux) throw new Error(`No Linux pay-as-you-go meter for ${sku} in ${region} ${currency}`);
  if (linux.currencyCode !== currency) throw new Error(`Expected ${currency}, got ${linux.currencyCode}`);
  if (!Array.isArray(linux.savingsPlan) || linux.savingsPlan.length < 2) {
    throw new Error(`${sku} ${region} ${currency} did not include 1-year and 3-year savings plans`);
  }
  console.log(`${currency} ${region} ${sku} payg=${linux.retailPrice} savings=${linux.savingsPlan.map((plan) => plan.term + ":" + plan.retailPrice).join(", ")}`);
}

await pull("USD", "canadacentral", "Standard_D4s_v5");
await pull("CAD", "canadacentral", "Standard_D4s_v5");
await pull("USD", "eastus", "Standard_D2s_v5");
await pull("CAD", "eastus", "Standard_D2s_v5");
console.log("live retail checks passed");
