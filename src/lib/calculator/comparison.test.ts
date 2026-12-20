import { describe, expect, it } from "vitest";
import { compare } from "./comparison";
import type { QuoteState, RatePart } from "./types";

const terms = { customer: "Test", agreement: "EA", discountPct: 35, discountCommitments: false };
const input = (...parts: RatePart[]): QuoteState => ({ quote: { parts, currency: "CAD", fetchedAt: "2026-01-01", source: "live" } });
const vm = { label: "Compute", payg: 100, ri1: 72, ri3: 49, sp1: 80, sp3: 55, flexible: true };
const license = { label: "License", payg: 20 };

describe("Architecture scenarios", () => {
  it("uses agreement PAYG as the baseline, including software, and keeps higher priced alternatives visible", () => {
    const { scenarios } = compare([input(vm, license)], terms, "CAD");
    expect(scenarios.map((s) => s.monthly)).toEqual([78, 85, 62, 93, 68]);
    expect(scenarios.map((s) => s.saving)).toEqual([0, -7, 16, -15, 10]);
    expect(scenarios[1].list).toBe(92);
  });
  it("only discounts commitment components when explicitly requested", () => {
    const { scenarios } = compare([input(vm, license)], { ...terms, discountCommitments: true }, "CAD");
    expect(scenarios[1].monthly).toBeCloseTo(92 * 0.65);
    expect(scenarios[3].monthly).toBeCloseTo(100 * 0.65);
  });
  it("prices uncovered charges as PAYG in a mixed portfolio and exposes the coverage", () => {
    const { scenarios, lines } = compare([input(vm), input({ ...vm, ri1: undefined }), input(license)], terms, "CAD");
    expect(scenarios[1]).toMatchObject({ monthly: 72 + 65 + 13, covered: 1, eligible: 2 });
    expect(lines[1].scenarios[1].monthly).toBeNull();
    expect(lines[2].scenarios[1].monthly).toBeNull();
    expect(scenarios[2].covered).toBe(2);
  });
  it("distinguishes genuine zero usage from missing terms", () => {
    const { scenarios } = compare([input({ label: "Transfer", payg: 0 })], terms, "CAD");
    expect(scenarios.map((s) => s.monthly)).toEqual([0, null, null, null, null]);
  });
  it("withholds totals when pricing is missing, pending or in another currency", () => {
    for (const bad of [{}, { error: "Unavailable" }, input(), input({ ...vm, payg: NaN }),
      { quote: { ...input(vm).quote!, currency: "USD" } }]) {
      const { scenarios, lines } = compare([input(vm), bad], terms, "CAD");
      expect(scenarios.every((s) => s.monthly === null)).toBe(true);
      expect(lines[0].scenarios[0].monthly).toBe(65);
    }
  });
});
