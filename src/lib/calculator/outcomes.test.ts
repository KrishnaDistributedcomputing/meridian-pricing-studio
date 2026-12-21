import { describe, expect, it } from "vitest";
import { projectOutcomes, type Runway } from "./outcomes";

const base: Runway = {
  monthly: 1000, fixedPct: 20, upfront: 500, target: 100,
  startPct: 0, rampMonths: 3, successPct: 80, value: 20,
};

describe("Outcome-based provisioning", () => {
  it("ramps only variable costs, adds setup once, and charges full capacity from month one in the baseline", () => {
    const result = projectOutcomes(base)!;
    expect(result.months).toHaveLength(12);
    expect(result.months.slice(0, 3)).toEqual([
      { month: 1, demand: 0, outcomes: 0, staged: 700, full: 1500, stagedCumulative: 700, fullCumulative: 1500 },
      { month: 2, demand: 50, outcomes: 40, staged: 600, full: 1000, stagedCumulative: 1300, fullCumulative: 2500 },
      { month: 3, demand: 100, outcomes: 80, staged: 1000, full: 1000, stagedCumulative: 2300, fullCumulative: 3500 },
    ]);
    expect(result.months[11]).toMatchObject({ month: 12, stagedCumulative: result.staged, fullCumulative: result.full });
    expect(result).toMatchObject({ outcomes: 840, staged: 11300, full: 12500, saved: 1200,
      benefit: 16800, stagedNet: 5500, fullNet: 4300, stagedUnit: 11300 / 840, fullUnit: 12500 / 840 });
  });

  it("reports unavailable unit costs and negative net value when all attempts fail", () => {
    expect(projectOutcomes({ ...base, successPct: 0 })).toMatchObject({
      outcomes: 0, benefit: 0, stagedUnit: null, fullUnit: null, stagedNet: -11300, fullNet: -12500,
    });
  });

  it.each([{ rampMonths: 1 }, { startPct: 100 }])("provisions at full demand immediately for %o", (settings) => {
    const result = projectOutcomes({ ...base, ...settings })!;
    expect(result.months.every((m) => m.demand === 100 && m.staged === m.full)).toBe(true);
    expect(result).toMatchObject({ outcomes: 960, staged: 12500, full: 12500, saved: 0 });
  });

  it("keeps costs equal for a fixed foundation even when demand grows slowly", () => {
    const result = projectOutcomes({ ...base, fixedPct: 100, rampMonths: 12 })!;
    expect(result.months.every((m) => m.stagedCumulative === m.fullCumulative)).toBe(true);
    expect(result.outcomes).toBeCloseTo(480);
    expect(result.saved).toBe(0);
  });

  it("does not round fractional outcomes or smooth the setup cost over the year", () => {
    const result = projectOutcomes({ ...base, monthly: 100, fixedPct: 0, upfront: 0, target: 3,
      startPct: 25, rampMonths: 12, successPct: 50, value: 0 })!;
    expect(result.months[0]).toMatchObject({ demand: 0.75, outcomes: 0.375, staged: 25, full: 100 });
    expect(result.months[11]).toMatchObject({ demand: 3, outcomes: 1.5, staged: 100 });
    expect(result.outcomes).toBeCloseTo(11.25);
    expect(result.staged).toBeCloseTo(750);
    expect(result.stagedUnit).toBeCloseTo(750 / 11.25);
    expect(result.stagedNet).toBeCloseTo(-750);
  });

  it("allows zero costs for successful outcomes", () => {
    expect(projectOutcomes({ ...base, monthly: 0, upfront: 0 })).toMatchObject({
      staged: 0, full: 0, stagedUnit: 0, fullUnit: 0, saved: 0,
    });
  });

  it("rejects malformed percentages, counts, amounts and unsafe results", () => {
    for (const key of Object.keys(base)) {
      for (const value of [Infinity, NaN, -1]) expect(projectOutcomes({ ...base, [key]: value })).toBeNull();
    }
    for (const setting of [
      { fixedPct: 101 }, { startPct: 100.01 }, { successPct: 110 }, { target: 0 }, { target: 0.5 },
      { rampMonths: 0 }, { rampMonths: 2.5 }, { rampMonths: 13 }, { target: Number.MAX_SAFE_INTEGER + 1 },
      { monthly: Number.MAX_SAFE_INTEGER }, { value: Number.MAX_SAFE_INTEGER }, { successPct: 1e-30 },
    ]) expect(projectOutcomes({ ...base, ...setting })).toBeNull();
  });
});
