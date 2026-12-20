import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FabricControls, FabricRecovery } from "@/components/fabric-controls";
import { compareOneLake, drillResult, fabricQueries } from "./continuity";
import { calculateFabric, pilot, type FabricRates } from "./engine";

const rates: FabricRates = {
  region: "canadacentral", payg: .2, ri1: 1042, ri3: 3126, hot: .025, hotDr: .045, cool: .0138,
  cold: .005, coolDr: .041, coldDr: .0095, cache: .24, spark: .20, source: "live", pricedAt: "2026-12-20T00:00:00Z",
};

describe("Fabric recovery", () => {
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
