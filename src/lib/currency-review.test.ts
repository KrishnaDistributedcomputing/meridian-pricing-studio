import { expect, it } from "vitest";
import { convertAmount, currencyCsv } from "./currency-review";

it("converts unrounded values including credits, but never manufactures a missing quote", () => {
  expect(convertAmount("1,200.004",1.4)).toBeCloseTo(1680.0056,8);
  expect(convertAmount(-5,1.4)).toBe(-7);
  expect(convertAmount("0",1.4)).toBe(0);
  for (const amount of [undefined, null, "", "1,0", "USD 2", Infinity, NaN]) expect(convertAmount(amount,1.4)).toBeNull();
  for (const rate of [0,-1,Infinity,NaN]) expect(convertAmount(1,rate)).toBeNull();
});

it("keeps both columns, input precision, conversion provenance and untrusted line names safe", () => {
  const csv = currencyCsv([["  =1+1", "2.3450"], ["No price",null]],{from:"USD",to:"CAD",rate:1.5,fetchedAt:"2026-12-21T02:00:00Z"});
  expect(csv).toContain("1 USD,1.5 CAD");
  expect(csv).toContain("2026-12-21T02:00:00Z");
  expect(csv).toContain("'=1+1,2.3450,3.5175");
  expect(csv).toContain("No price,,");
});
