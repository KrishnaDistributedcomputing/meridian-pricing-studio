import { describe, expect, it } from "vitest";
import { roiInputsFrom, roiProjection, typicalOneTimeCost } from "./roi";
import { DEFAULT_ROI, sanitizePlan } from "./finops/plan";

const base = { currentInfra: 6000, currentFacilities: 2000, currentLicensing: 1000, currentOps: 1000, oneTimeCost: 30000, overlapMonths: 0, discountPct: 0, azureOps: 0, refreshAvoided: 0, refreshMonth: 24, monthlyBenefit: 0, benefitConfidencePct: 50 };

describe("roiProjection", () => {
  it("compares staying with moving, with no overlap or growth", () => {
    const result = roiProjection(7000, 6000, base);
    expect(result.currentMonthly).toBe(10000);
    expect(result.investment).toBe(36000);
    expect(result.paybackMonth).toBe(12);
    const [one, three, five] = result.years;
    expect(one.netGain).toBeCloseTo(0, 6);
    expect(three.netGain).toBeCloseTo(72000, 6);
    expect(three.roiPct).toBeCloseTo(200, 6);
    expect(five.stayTotal).toBeCloseTo(600000, 6);
    expect(five.moveTotal).toBeCloseTo(456000, 6);
    expect(five.npv).toBeCloseTo(five.netGain, 6);
    expect(result.irrPct).toBeGreaterThan(50);
  });

  it("pays for both estates during the overlap and ramps Azure in", () => {
    const result = roiProjection(7000, 0, { ...base, oneTimeCost: 0, overlapMonths: 2 });
    // Month 1: stay 10000, move 3500 Azure + 10000 still running. Month 2: 7000 + 10000.
    expect(result.investment).toBe(20000);
    expect(result.years[0].moveTotal).toBeCloseTo(13500 + 17000 + 10 * 7000, 6);
    expect(result.paybackMonth).toBe(6);
  });

  it("counts an avoided refresh and only the confident share of soft benefits", () => {
    const result = roiProjection(10000, 0, { ...base, oneTimeCost: 0, refreshAvoided: 50000, refreshMonth: 24, monthlyBenefit: 2000, benefitConfidencePct: 50 });
    expect(result.years[0].hardSavings).toBeCloseTo(0, 6);
    expect(result.years[0].benefits).toBeCloseTo(12000, 6);
    expect(result.years[1].hardSavings).toBeCloseTo(50000, 6);
    expect(result.years[0].roiPct).toBeNull();
  });

  it("discounts later months, and shows a range for Azure costs", () => {
    const result = roiProjection(7000, 6000, { ...base, discountPct: 10 });
    expect(result.years[2].npv).toBeLessThan(result.years[2].netGain);
    expect(result.sensitivity.low).toBeGreaterThan(result.years[2].npv);
    expect(result.sensitivity.high).toBeLessThan(result.years[2].npv);
  });

  it("has no payback or IRR when Azure costs more and nothing else is gained", () => {
    const result = roiProjection(11000, 0, base);
    expect(result.paybackMonth).toBeNull();
    expect(result.irrPct).toBeNull();
    expect(result.years[2].netGain).toBeLessThan(0);
  });

  it("turns choices into figures with typical splits and costs", () => {
    const choices = { ...DEFAULT_ROI, currentMonthly: 10000, approach: "replatform" as const, refreshYear: 2, opsSavingPct: 40 };
    const inputs = roiInputsFrom(choices);
    expect(inputs.currentInfra + inputs.currentFacilities + inputs.currentLicensing + inputs.currentOps).toBeCloseTo(10000, 6);
    expect(inputs.oneTimeCost).toBe(typicalOneTimeCost(choices));
    expect(inputs.oneTimeCost).toBe(42000);
    expect(inputs.azureOps).toBeCloseTo(1500, 6);
    expect(inputs.refreshAvoided).toBe(144000);
    expect(inputs.refreshMonth).toBe(18);
    expect(roiInputsFrom({ ...choices, hosting: "cloud" }).refreshAvoided).toBe(0);
    expect(roiInputsFrom({ ...choices, oneTimeCost: 5000 }).oneTimeCost).toBe(5000);
  });

  it("keeps ROI choices on a sheet plan and clamps them", () => {
    const plan = sanitizePlan({ roi: { currentMonthly: -5, hosting: "mars", oneTimeCost: "", discountPct: 99, overlapMonths: 99, refreshYear: 7 } });
    expect(plan.roi).toMatchObject({ currentMonthly: 0, hosting: "onprem", oneTimeCost: null, discountPct: 50, overlapMonths: 24, refreshYear: 3 });
    expect(sanitizePlan({}).roi).toBeUndefined();
  });
});
