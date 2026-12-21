import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FabricControls, FabricRecovery } from "@/components/fabric-controls";
import { compareOneLake, drillResult, fabricQueries } from "./continuity";
import { calculateFabric, pilot, type FabricRates } from "./engine";
import { fabricRegionReview } from "./regions";

const rates: FabricRates = {
  region: "canadacentral", payg: .2, ri1: 1042, ri3: 3126, hot: .025, hotDr: .045, cool: .0138,
  cold: .005, coolDr: .041, coldDr: .0095, cache: .24, spark: .20, source: "live", pricedAt: "2026-12-20T00:00:00Z",
};

describe("Fabric recovery", () => {
  it("checks Fabric support on both sides and respects directional Azure pairings", () => {
    expect(fabricRegionReview("canadacentral")).toMatchObject({pair:"canadaeast",pairedWorkloads:true,monitoring:"unavailable"});
    expect(fabricRegionReview("canadaeast")).toMatchObject({pair:"canadacentral",pairedWorkloads:true,monitoring:"verify"});
    expect(fabricRegionReview("westus3").pair).toBe("eastus");
    expect(fabricRegionReview("eastus").pair).toBe("westus");
    expect(fabricRegionReview("francecentral")).toMatchObject({pair:"francesouth",pairedWorkloads:false});
    expect(fabricRegionReview("francesouth").workloads).toBe("power-bi-only");
    expect(fabricRegionReview("unknown")).toMatchObject({pair:undefined,workloads:"unlisted",pairedWorkloads:false});
  });

  it("separates retail price comparisons from confirmed replication and flags monitoring gaps without prices", () => {
    const recovery = (region: string) => renderToStaticMarkup(createElement(FabricRecovery,{
      input:{...pilot,region}, rates:{...rates,region}, busy:false, apply:()=>{},
    }));
    expect(recovery("canadacentral")).toContain("Canada Central → Canada East");
    expect(recovery("francecentral")).toContain("Price comparison only");
    const unpaired = recovery("malaysiawest");
    expect(unpaired).toContain("No Azure pair is listed");
    expect(unpaired).toContain("303.30");
    const audit = (region: string) => renderToStaticMarkup(createElement(FabricControls,{region}));
    expect(audit("canadacentral")).toContain("Monitor hub run history");
    expect(audit("canadaeast")).not.toContain("Monitor hub run history");
  });

  it("reconciles the same quote both ways without adding capacity or replicating cache", () => {
    for (const plan of ["payg","ri-1","ri-3"] as const) {
      const input = { ...pilot, plan, cool: 2000, cold: 1500, cache: 250, spark: 55, extra: 78 };
      const result = compareOneLake(input,rates);
      expect(result.gb).toBe(4000);
      expect(result.difference).toBeCloseTo(500*.02 + 2000*.0272 + 1500*.0045);
      expect(result.tiers.reduce((n,tier) => n+tier.difference,0)).toBeCloseTo(result.difference);
      expect(result.primary).toBe(calculateFabric(input,rates).monthly);
      const protectedInput = { ...input,bcdr:true };
      expect(result.paired).toBe(calculateFabric(protectedInput,rates).monthly);
      expect(result.paired - result.primary).toBeCloseTo(result.difference);
      expect(compareOneLake(protectedInput,rates)).toEqual(result);
    }
  });

  it("labels both recovery options as subtotals when license pricing is missing", () => {
    const input = { ...pilot, pro: 0 };
    const html = renderToStaticMarkup(createElement(FabricRecovery, { input, rates, busy:false, apply:()=>{} }));
    expect(html).toContain("Both monthly subtotals exclude 10 unpriced Power BI Pro seats");
    expect(html).toContain("153.30");
    expect(html).toContain("163.30");
  });

  it("keeps a cache-only estimate unchanged and rejects a stale region", () => {
    expect(compareOneLake({...pilot,hot:0,cache:20},rates).difference).toBe(0);
    expect(()=>compareOneLake({...pilot,region:"eastus"},rates)).toThrow();
  });

  it("compares only selected storage tiers and never displays an unpriced DR option", () => {
    const partial = {...rates,ri3:null,cache:null,coldDr:null};
    expect(compareOneLake(pilot,partial).tiers.map(tier=>tier.tier)).toEqual(["hot"]);
    const markup = renderToStaticMarkup(createElement(FabricRecovery,{
      input:{...pilot,cold:50}, rates:partial, busy:false, apply:()=>{},
    }));
    expect(markup).toContain("cold BCDR");
    expect(markup).not.toContain("data-fabric-protected");
    expect(markup).not.toContain("Include BCDR in quote");
  });

  it("compares drill evidence with the pilot RPO and RTO independently", () => {
    expect(drillResult("60","480")).toEqual({gap:0,restore:0});
    expect(drillResult("0","510")).toEqual({gap:-60,restore:30});
    expect(drillResult("75","400")).toEqual({gap:15,restore:-80});
    for (const missing of ["", " ", "0.5", "-2", "NaN"]) expect(drillResult(missing,"8")).toBeUndefined();
  });

  it("displays controls during a price outage and prices only a current quote", () => {
    const markup = renderToStaticMarkup(createElement(FabricControls, {quote:calculateFabric(pilot,rates)}));
    expect(markup).toContain("140.00");
    expect(markup.match(/data-fabric-stop=/g)).toHaveLength(4);
    expect(markup).toContain("fabric-audit");
    expect(markup).toContain("fabric-governance");
    for (const example of fabricQueries) expect(example.query).toMatch(/^ItemJobEventLogs\n\| where Timestamp/);
    const controls = { input:pilot, busy:false, apply:()=>{} };
    expect(renderToStaticMarkup(createElement(FabricRecovery,controls))).not.toContain("data-fabric-protected");
    const live = renderToStaticMarkup(createElement(FabricRecovery,{ ...controls,rates }));
    expect(live).toContain("303.30");
    expect(live).toContain("293.30");
    expect(live).toContain("Include BCDR in quote");
  });
});
