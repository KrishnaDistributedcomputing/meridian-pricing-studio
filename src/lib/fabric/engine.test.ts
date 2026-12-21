import { expect, it } from "vitest";
import { REGIONS } from "../azure/regions";
import { fabricCsv } from "./csv";
import { calculateFabric, FABRIC_REGIONS, fabricGroups, fabricRegionFromUrl, pilot, scenarios, validFabricInput, type FabricRates } from "./engine";
const rates: FabricRates = {
  region: "canadacentral", payg: .2, ri1: 1042, ri3: 3126, hot: .025, hotDr: .045, cool: .0138,
  cold: .005, coolDr: .041, coldDr: .0095, cache: .24, spark: .20, source: "live", pricedAt: "2026-12-20T00:00:00Z",
};
it("reconciles the shared F4 pilot and external seats without per-workload duplication", () => {
  const result = calculateFabric(pilot, rates);
  expect(result.lines.map(l=>l.key)).toEqual(["payg","hot","pro"]);
  expect(result.monthly).toBeCloseTo(4*176*.2 + 500*.025 + 10*14);
  expect(result.annual).toBeCloseTo(3519.60);
  expect(result.alternatives["ri-1"]).toBeCloseTo(1042*4/12);
  expect(result.alternatives["ri-3"]).toBeCloseTo(3126*4/36);
});
it("allows planning with unpriced Pro seats but exports only fully priced or covered seats", () => {
  const free = { ...pilot, pro: 0 };
  expect(validFabricInput(free)).toBe(true);
  const partial = calculateFabric(free, rates);
  expect(partial.unpricedSeats).toBe(10);
  expect(partial.monthly).toBeCloseTo(4 * 176 * .2 + 500 * .025);
  expect(partial.lines.at(-1)?.formula).toContain("excluded");
  expect(() => fabricCsv(free, rates)).toThrow("Power BI Pro seat price");
  expect(calculateFabric({ ...free, cu: 64 }, rates).unpricedSeats).toBe(2);
  for (const complete of [
    { ...free, cu: 64, coveredAuthors: 2 },
    { ...free, coveredAuthors: 2, coveredViewers: 8 },
    { ...free, pro: .01 },
  ]) {
    expect(calculateFabric(complete, rates).unpricedSeats).toBe(0);
    expect(fabricCsv(complete, rates)).toContain("Total,,,,");
  }
});
it("rounds the CSV total like the on-screen quote and annualizes unrounded amounts", () => {
  const csv = fabricCsv({ ...pilot, hot: 9 }, rates);
  // 140.8 + 9 × 0.025 + 140 = 281.025. Number.toFixed(2) would report 281.02.
  expect(csv).toContain("9,0.025,0.225000,2.700000,Azure retail");
  expect(csv).toContain("Total,,,,281.03,3372.30");
  const committed = fabricCsv({ ...pilot, plan: "ri-3", hours: 0, extra: 25 }, rates);
  expect(committed).toContain("4,3126,347.333333,4168.000000");
  expect(committed).toContain("Reservation term commitment (already amortized),12504.00");
  expect(committed).toContain("Total,,,,524.83,6298.00");
});
it("keeps a half-cent boundary intact when adding fractional OneLake charges", () => {
  const input = { ...pilot, cu: 2, hours: 324, hot: 3, coveredAuthors: 2, coveredViewers: 8 };
  // USD 129.60 capacity + 0.075 storage. Binary addition can yield 129.67499999999998.
  const quote = calculateFabric(input, rates);
  expect(quote.monthly).toBe(129.675);
  expect(quote.annual).toBeCloseTo(1556.10, 8);
  expect(fabricCsv(input, rates)).toContain("Total,,,,129.68,1556.10");
  // Keep sub-cent amounts below that boundary distinct.
  expect(fabricCsv(input, { ...rates, hot: .024999 })).toContain("Total,,,,129.67,1556.10");
});

it("replaces tier costs on BCDR and keeps cache, autoscale and external costs distinct", () => {
  const result = calculateFabric({...pilot,hot:200,cool:100,cold:120,bcdr:true,cache:30,extra:40,spark:35},rates);
  expect(result.lines.map(l=>l.key)).toEqual(["payg","spark","hotDr","coolDr","coldDr","cache","pro","extra"]);
  expect(result.storage + result.dr).toBeCloseTo(9 + 4.1 + 1.14 + 7.2);
  expect(result.capacity).toBeCloseTo(147.8);
  expect(result.monthly).toBeCloseTo(result.capacity + result.storage + result.dr + result.licenses + 40);
});
it("distinguishes qualifying viewers at F64 from paid publishers and covered users", () => {
  const base = {...pilot,coveredAuthors:1,coveredViewers:2};
  expect(calculateFabric({...base,cu:32},rates).seats).toBe(7);
  expect(calculateFabric({...base,cu:64},rates).seats).toBe(1);
  expect(calculateFabric(scenarios[2].input,rates).seats).toBe(25);
});
it("prices the two largest documented sizes per CU and flags regional limits on export", () => {
  for (const cu of [4096, 8192]) {
    const input = {...pilot,cu,bcdr:true};
    expect(validFabricInput(input)).toBe(true);
    expect(calculateFabric(input,rates).pool).toBeCloseTo(cu * pilot.hours * rates.payg);
    const csv = fabricCsv(input,rates);
    expect(csv).toContain(`Verify F${cu} availability`);
    expect(csv).toContain("OneLake replication to Canada East");
  }
  expect(validFabricInput({...pilot,cu:16384})).toBe(false);
});
it("charges storage and the full commitment while paused", () => {
  const paused = {...pilot,hours:0};
  expect(calculateFabric(paused,rates).monthly).toBe(152.5);
  const result = calculateFabric({...paused,plan:"ri-3"},rates);
  expect(result.commitment).toBe(12504);
  expect(result.monthly).toBeCloseTo(12504/36+152.5);
});
it("rejects invalid inputs and inconsistent regions", () => {
  for (const patch of [{authors:-1},{hours:745},{plan:"monthly"},{cu:5},{hot:NaN},{pro:0.005},{spark:Infinity},{bcdr:1},{coveredViewers:9},{region:"test"},{rate:1}]) {
    expect(validFabricInput({...pilot,...patch})).toBe(false);
  }
  expect(()=>calculateFabric(pilot,{...rates,region:"westus2"})).toThrow();
});

it("lists every commercial Azure location once and preserves the original eight", () => {
  const commercial = REGIONS.map(region => region.id).filter(id=>id!=="global").sort();
  expect([...FABRIC_REGIONS].sort()).toEqual(commercial);
  expect(fabricGroups.flatMap(group=>group.regions.map(r=>r.id)).sort()).toEqual(commercial);
  expect(new Set(FABRIC_REGIONS).size).toBe(commercial.length);
  for (const region of ["canadacentral","eastus","eastus2","westus2","westeurope","northeurope","uksouth","australiaeast"]) {
    expect(validFabricInput({...pilot,region})).toBe(true);
  }
  expect(validFabricInput({...pilot,region:"global"})).toBe(false);
});

it("resolves a regional link without silently substituting the default for a bad region", () => {
  const resolve = (query:string) => fabricRegionFromUrl(new URLSearchParams(query));
  expect(resolve("")).toBe("canadacentral");
  expect(resolve("region=EastUS&ref=design")).toBe("eastus");
  for (const region of FABRIC_REGIONS) expect(resolve("region="+region)).toBe(region);
  for (const input of ["region=", "region=global", "region=unknown", "region=eastus&region=westus"]) expect(resolve(input)).toBe("");
});
