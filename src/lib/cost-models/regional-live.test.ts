import { expect, it } from "vitest";
import { buildRetailUrl } from "@/lib/azure/url";
import type { RetailItem } from "@/lib/azure/client";

// Public pricing only. Never send a workbook, tenant or subscription identifier.
it("checks Microsoft regional gateway meters against the North Central US report", async () => {
  const base = "serviceName eq 'API Management' and meterName eq 'Standard v2 Unit'";
  const basket = "(" + base + ") or (serviceName eq 'Foundry Models' and (meterName eq 'GPT 5 Mini Inpt Glbl 1M Tokens' or meterName eq 'GPT 5 Mini outpt Glbl 1M Tokens')) or (serviceName eq 'Log Analytics' and meterName eq 'Analytics Logs Data Ingestion') or (serviceName eq 'Storage' and productName eq 'General Block Blob v2' and meterName eq 'Cool LRS Data Stored')";
  for (const [i, filter] of [base + " and armRegionName eq 'northcentralus'", basket, base,
    "serviceName eq 'API Management' and armRegionName eq 'northcentralus'"].entries()) {
    const url = new URL(buildRetailUrl(filter, "USD"));
    if (i > 1) url.searchParams.delete("meterRegion");
    const response = await fetch(url, {signal:AbortSignal.timeout(14000)});
    console.log("[regional] status", i, response.status);
    expect(response.ok).toBe(true);
    const payload = await response.json() as {Items:RetailItem[]; NextPageLink?: string};
    const rows = payload.Items.filter(r => r.type === "Consumption");
    const compact = (r:RetailItem) => [r.armRegionName,r.productName,r.skuName,r.meterName,r.unitOfMeasure,r.tierMinimumUnits,r.retailPrice,r.isPrimaryMeterRegion];
    console.log("[regional] details",i,rows.length,!!payload.NextPageLink,JSON.stringify(rows.filter(r =>
      ["northcentralus", "eastus"].includes(r.armRegionName) && (i !== 3 || /v2/i.test(r.meterName))).map(compact)));
    if (i===1) {
      const meters = new Set(rows.map(r => r.meterName));
      for (const meter of meters) console.log("[regional] coverage", meter, rows.filter(r => r.meterName === meter && r.retailPrice > 0).map(r=>r.armRegionName).join(","));
      expect(meters.size).toBe(5);
    }
  }
},65000);
