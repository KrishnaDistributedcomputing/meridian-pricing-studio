import { expect, it } from "vitest";
import { calculateFabric, pilot, scenarios, validFabricInput, type FabricRates } from "./engine";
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
