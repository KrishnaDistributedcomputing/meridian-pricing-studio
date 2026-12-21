import { describe, expect, it } from "vitest";
import { costSheet } from "../pricing/engine";
import { growthProjection } from "../growth";
import { roiInputsFrom, roiProjection } from "../roi";
import { blankDocument, type BomLine, type EstimateDocument } from "../pricing/types";
import { forecast, rampShare } from "./forecast";
import { applyRecommendation, chooseCommitment, combinedSavings, commitmentCoverage, phaseOf, recommendations, SCHEDULED_HOURS } from "./optimize";
import { governanceBicep } from "./governance-kit";
import { addMonths, DEFAULT_ROI, environmentOf, sanitizePlan } from "./plan";
import { maturityOf, readiness } from "./readiness";
import { showback, showbackCsv } from "./showback";

function vm(overrides: Partial<BomLine> = {}): BomLine {
  return {
    id: overrides.id ?? "vm",
    kind: "vm",
    serviceName: "Virtual Machines",
    serviceFamily: "Compute",
    role: "App tier",
    group: "Web",
    notes: "",
    region: "canadacentral",
    quantity: 1,
    hoursPerMonth: 730,
    model: "payg",
    riBilling: "monthly",
    hybridBenefit: null,
    spec: "",
    sku: "Standard_D4s_v5",
    prices: {
      standard: { unit: "hour", payg: 0.4, sp1: 0.3, sp3: 0.2, ri1: 2400, ri3: 6000, spot: 0.08 },
      ahb: { unit: "hour", payg: 0.2, sp1: 0.15, sp3: 0.1, ri1: 1200, ri3: 2190 },
      devtest: { unit: "hour", payg: 0.2 },
    },
    components: [],
    pricedCurrency: "USD",
    priceSource: "live",
    pricedAt: new Date().toISOString(),
    draft: {},
    ...overrides,
  };
}

function sheet(items: BomLine[], extra: Partial<EstimateDocument> = {}): EstimateDocument {
  return { ...blankDocument({ items }), ...extra };
}

describe("environment", () => {
  it("prefers the explicit value, then reads the tag and name", () => {
    expect(environmentOf(vm({ environment: "production", group: "dev" })).environment).toBe("production");
    expect(environmentOf(vm({ group: "UAT" })).environment).toBe("nonproduction");
    expect(environmentOf(vm({ role: "Prod API" })).environment).toBe("production");
    expect(environmentOf(vm({ group: "Hub network" })).environment).toBe("shared");
    expect(environmentOf(vm({ group: "Web", role: "App tier" })).environment).toBeNull();
    expect(environmentOf(vm({ role: "Product catalog" })).environment).toBeNull();
  });
});

describe("plan", () => {
  it("drops bad values and duplicate waves", () => {
    const plan = sanitizePlan({ monthlyBudget: -5, alertPct: 0, startMonth: "2027-13", horizonMonths: 7, growthPctPerYear: "x", waves: [{ group: "A", startOffset: 99, rampMonths: 0 }, { group: "A" }, { nope: 1 }] });
    expect(plan.monthlyBudget).toBe(0);
    expect(plan.alertPct).toBe(1);
    expect(plan.startMonth).toMatch(/^\d{4}-\d{2}$/);
    expect(plan.horizonMonths).toBe(36);
    expect(plan.growthPctPerYear).toBe(0);
    expect(plan.waves).toEqual([{ group: "A", startOffset: 35, rampMonths: 1 }]);
  });

  it("labels months across a year boundary", () => {
    expect(addMonths("2026-11", 2).key).toBe("2027-01");
  });
});

describe("recommendations", () => {
  it("recalculates overlapping discounts, schedules and licence changes before summing savings", () => {
    const doc = sheet([vm({ group: "Dev" })], { eaDiscountPct: 10, supportPlan: "standard" });
    const before = costSheet(doc);
    const recs = recommendations(doc, before.lines);
    expect(recs.reduce((sum, rec) => sum + rec.monthlySavings, 0)).toBeGreaterThan(before.lines[0].monthly);
    const result = combinedSavings(doc, recs, before.lines);
    const after = costSheet(result.optimized);
    expect(after.monthly).toBeCloseTo(100 + 0.2 * 260 * 0.9);
    expect(result.savings).toBeCloseTo(before.monthly - after.monthly);
    expect(result.optimized.items[0]).toMatchObject({ hybridBenefit: true, hoursPerMonth: 260 });
    expect(doc.items[0].hoursPerMonth).toBe(730);
  });
  it("does not recommend an incomplete licence quote as 100% savings", () => {
    const line = vm({ prices: { standard: { unit: "hour", payg: 0.4 }, ahb: { unit: "usage", payg: 0.1 } } });
    expect(recommendations(sheet([line]))).toEqual([]);
  });

  it("does not recommend a savings plan that costs more than part-time usage", () => {
    const line = vm({ hoursPerMonth: 520, prices: { standard: { unit: "hour", payg: 0.4, sp1: 0.3 } } });
    expect(recommendations(sheet([line]))).toEqual([]);
  });
  it("suggests a commitment for steady compute and applies it", () => {
    const doc = sheet([vm({ hybridBenefit: false })]);
    const recs = recommendations(doc);
    const commit = recs.find((rec) => rec.kind === "commitment");
    expect(commit?.patches[0].patch.model).toBe("sp-3");
    expect(commit?.monthlySavings).toBeCloseTo((0.4 - 0.2) * 730, 5);
    const applied = applyRecommendation(doc, commit!);
    expect(applied.items[0].model).toBe("sp-3");
    expect(costSheet(applied).monthly).toBeCloseTo(0.2 * 730, 5);
  });

  it("schedules always-on non-production compute instead of committing it", () => {
    const recs = recommendations(sheet([vm({ group: "Dev", hybridBenefit: false })]));
    expect(recs.some((rec) => rec.kind === "commitment")).toBe(false);
    const schedule = recs.find((rec) => rec.kind === "schedule");
    expect(schedule?.patches[0].patch.hoursPerMonth).toBe(SCHEDULED_HOURS);
    expect(schedule?.monthlySavings).toBeCloseTo(0.4 * (730 - SCHEDULED_HOURS), 5);
    expect(recs.find((rec) => rec.kind === "dev-test")?.patches).toEqual([]);
  });

  it("offers Hybrid Benefit only where it is not already on", () => {
    expect(recommendations(sheet([vm()])).some((rec) => rec.kind === "hybrid-benefit")).toBe(true);
    expect(recommendations(sheet([vm()], { hybridBenefit: true })).some((rec) => rec.kind === "hybrid-benefit")).toBe(false);
    expect(recommendations(sheet([vm({ hybridBenefit: true })])).some((rec) => rec.kind === "hybrid-benefit")).toBe(false);
  });

  it("suggests Spot for batch work and does not also suggest a commitment", () => {
    const recs = recommendations(sheet([vm({ role: "Batch workers", hybridBenefit: false })]));
    expect(recs.map((rec) => rec.kind)).toContain("spot");
    expect(recs.map((rec) => rec.kind)).not.toContain("commitment");
  });

  it("skips savings-plan rates where 1 and 3 years match, a sign of a mismatched meter", () => {
    const line = vm({ hybridBenefit: false, prices: { standard: { unit: "hour", payg: 0.365, sp1: 0.073, sp3: 0.073 } } });
    expect(recommendations(sheet([line])).some((rec) => rec.kind === "commitment")).toBe(false);
  });

  it("ignores lines that are already committed or unpriced", () => {
    const recs = recommendations(sheet([vm({ model: "ri-3", hybridBenefit: true }), vm({ id: "x", prices: { standard: { unit: "hour" } } })]));
    expect(recs).toEqual([]);
  });

  it("measures commitment coverage of always-on compute", () => {
    const doc = sheet([vm({ model: "sp-3" }), vm({ id: "b" }), vm({ id: "c", group: "Test" })]);
    const coverage = commitmentCoverage(doc);
    expect(coverage.ratio).toBeGreaterThan(0);
    expect(coverage.ratio).toBeLessThan(1);
  });
});

describe("forecast", () => {
  it("starts fixed payments at the wave start and ramps Windows licences separately", () => {
    const doc = sheet([vm({ group: "constructor", model: "ri-1", hoursPerMonth: 200, prices: {
      standard: { unit: "hour", ri1: 1200, commitmentLicenseHourly: 0.2, payg: 0.5 },
    } })], { supportPlan: "standard", eaDiscountPct: 10, finops: sanitizePlan({
      growthPctPerYear: 10, waves: [{ group: "constructor", startOffset: 1, rampMonths: 2 }],
    }) });
    const fc = forecast(doc);
    expect(fc.fixedMonthly).toBeCloseTo(90 + 100);
    expect(fc.months[0].total).toBe(100);
    expect(fc.months[1].byGroup["constructor"]).toBeCloseTo(90 + 18 * (1.1 ** (1 / 12)));
    expect(fc.months[12].total).toBeCloseTo(100 + 90 + 36 * 1.1);
  });

  it("reconciles the forecast, growth and ROI projections for fixed support and savings plans", () => {
    const doc = sheet([vm({ model: "sp-1" })], {
      supportPlan: "standard", finops: sanitizePlan({ growthPctPerYear: 20 }),
    });
    const fc = forecast(doc);
    const growth = growthProjection(fc.steadyState, 20, 0, [], fc.fixedMonthly);
    const inputs = { ...roiInputsFrom(DEFAULT_ROI), overlapMonths: 3, oneTimeCost: 0, azureOps: 0 };
    const roi = roiProjection(fc.steadyState, 0, inputs, 20, [], fc.fixedMonthly);
    expect(fc.total).toBeCloseTo((100 + 0.3 * 730) * 36);
    expect(growth[1].cumulative).toBeCloseTo(fc.total);
    expect(roi.years[1].moveTotal).toBeCloseTo(fc.total);
  });
  it("ramps waves, adds growth and flags the budget", () => {
    expect(rampShare(0, 2, 2)).toBe(0);
    expect(rampShare(2, 2, 2)).toBe(0.5);
    expect(rampShare(5, 2, 2)).toBe(1);
    const doc = sheet([vm({ group: "Web" }), vm({ id: "b", group: "Data" })], {
      finops: { monthlyBudget: 400, alertPct: 80, startMonth: "2027-01", horizonMonths: 12, growthPctPerYear: 0, waves: [{ group: "Data", startOffset: 3, rampMonths: 2 }], unitName: "", unitsPerMonth: 0 },
    });
    const fc = forecast(doc);
    expect(fc.months).toHaveLength(12);
    expect(fc.months[0].total).toBeCloseTo(292, 5);
    expect(fc.months[3].total).toBeCloseTo(292 * 1.5, 5);
    expect(fc.months[4].total).toBeCloseTo(584, 5);
    expect(fc.firstAlert?.label).toBe("Apr 2027");
    expect(fc.firstOverrun?.key).toBe("2027-04");
    expect(fc.years[0].total).toBeCloseTo(fc.total, 5);
  });

  it("charges upfront reservations once per term", () => {
    const doc = sheet([vm({ model: "ri-1", riBilling: "upfront" })], { finops: { ...sanitizePlan({}), horizonMonths: 24 } });
    const fc = forecast(doc);
    expect(fc.months[0].upfront).toBeCloseTo(2400, 5);
    expect(fc.months[1].total).toBe(0);
    expect(fc.months[12].upfront).toBeCloseTo(2400, 5);
  });
});

describe("showback", () => {
  it("allocates by cost centre and spreads shared costs", () => {
    const doc = sheet([
      vm({ id: "a", costCenter: "CC-100" }),
      vm({ id: "b", costCenter: "CC-200", quantity: 3 }),
      vm({ id: "c", environment: "shared", role: "Firewall" }),
    ]);
    const plain = showback(doc, "costCenter", false);
    expect(plain.rows.map((row) => row.key)).toEqual(["CC-200", "CC-100", "Unallocated"]);
    expect(plain.allocatedRatio).toBeCloseTo(0.8, 5);
    const spread = showback(doc, "costCenter", true);
    expect(spread.rows.map((row) => row.key)).toEqual(["CC-200", "CC-100"]);
    expect(spread.rows[0].shared).toBeCloseTo(292 * 0.75, 5);
    expect(spread.total).toBeCloseTo(plain.total, 5);
    expect(showbackCsv(doc, spread, "costCenter")).toContain("CC-200,1,876.00,219.00,1095.00");
  });

  it("splits a line across teams and gives the rest to its owner", () => {
    const doc = sheet([vm({ id: "k", owner: "platform", teamSplit: [{ team: "payments", pct: 60 }, { team: "search", pct: 25 }] }), vm({ id: "v", owner: "search" })]);
    const rows = showback(doc, "team", false).rows;
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row.direct]));
    const one = showback(sheet([vm()]), "owner", false).total;
    expect(byKey.payments).toBeCloseTo(one * 0.6, 5);
    expect(byKey.search).toBeCloseTo(one * 0.25 + one, 5);
    expect(byKey.platform).toBeCloseTo(one * 0.15, 5);
  });

  it("neutralises spreadsheet formulas in CSV", () => {
    const doc = sheet([vm({ costCenter: "=HYPERLINK(1)" })]);
    expect(showbackCsv(doc, showback(doc, "costCenter", false), "costCenter")).toContain("'=HYPERLINK(1)");
  });
});

describe("readiness", () => {
  it("scores an untagged sheet low and a well-run one higher", () => {
    const weak = readiness(sheet([vm()]));
    const strong = readiness(
      sheet(
        [
          vm({ environment: "production", costCenter: "CC-1", model: "sp-3" }),
          vm({ id: "m", serviceName: "Log Analytics", environment: "shared", costCenter: "CC-1", prices: { standard: { unit: "month", payg: 10 } } }),
        ],
        { clientName: "Contoso", projectName: "Move", supportPlan: "standard", finops: { ...sanitizePlan({}), monthlyBudget: 1000 } },
      ),
    );
    expect(weak.score).toBeLessThan(strong.score);
    expect(weak.checks.find((check) => check.id === "budget")?.status).toBe("fail");
    expect(strong.checks.find((check) => check.id === "budget")?.status).toBe("pass");
    expect(strong.checks.find((check) => check.id === "baseline")?.finding).toMatch(/threat protection/);
  });
});

describe("Microsoft guidance", () => {
  it("picks a reservation for stable production and a savings plan otherwise", () => {
    const options = [
      { model: "ri-3" as const, monthly: 100 },
      { model: "sp-3" as const, monthly: 130 },
      { model: "sp-1" as const, monthly: 170 },
    ];
    expect(chooseCommitment(options, true)?.pick.model).toBe("ri-3");
    expect(chooseCommitment(options, true)?.alternative?.model).toBe("sp-3");
    expect(chooseCommitment(options, false)?.pick.model).toBe("sp-3");
    expect(chooseCommitment(options.filter((o) => o.model === "ri-3"), false)?.pick.model).toBe("ri-3");
    expect(chooseCommitment([], true)).toBeNull();
  });

  it("orders advice as waste, then pricing, then commitments", () => {
    const recs = recommendations(sheet([
      vm({ id: "prod", environment: "production", hybridBenefit: false, prices: { standard: { unit: "hour", payg: 0.4, sp1: 0.3, sp3: 0.2, ri1: 2400, ri3: 4000 } } }),
      vm({ id: "dev", group: "Dev", hybridBenefit: false }),
      vm({ id: "lic" }),
    ]));
    const phases = recs.map((rec) => phaseOf(rec.kind));
    expect(phases).toEqual([...phases].sort((a, b) => ["waste", "pricing", "commit"].indexOf(a) - ["waste", "pricing", "commit"].indexOf(b)));
    expect(phases[0]).toBe("waste");
    expect(recs.find((rec) => rec.id === "commit:prod")?.patches[0].patch.model).toBe("ri-3");
  });

  it("maps checks to the FinOps lifecycle, scores maturity and checks tags and unit economics", () => {
    const result = readiness(sheet([vm()]));
    expect(result.checks.every((check) => ["Inform", "Optimize", "Operate"].includes(check.phase))).toBe(true);
    expect(result.checks.find((check) => check.id === "budget")?.refs).toContain("CO:04 Set spending guardrails");
    expect(result.checks.find((check) => check.id === "tags")?.status).toBe("fail");
    expect(result.checks.find((check) => check.id === "unit")?.status).toBe("warn");
    expect(maturityOf(30)).toBe("Crawl");
    expect(maturityOf(60)).toBe("Walk");
    expect(maturityOf(90)).toBe("Run");
    const tagged = readiness(sheet([vm({ costCenter: "CC1", owner: "team-a", environment: "production" })], { finops: { ...sanitizePlan({}), unitName: "orders", unitsPerMonth: 1000 } }));
    expect(tagged.checks.find((check) => check.id === "tags")?.status).toBe("pass");
    expect(tagged.checks.find((check) => check.id === "unit")?.finding).toMatch(/USD per orders/);
  });

  it("writes a Bicep budget with the sheet's alert and tag policies", () => {
    const doc = sheet([vm({ costCenter: "CC-9" })], { name: "Contoso */ move", finops: { ...sanitizePlan({}), monthlyBudget: 1500.4, alertPct: 75, startMonth: "2027-02" } });
    const bicep = governanceBicep(doc);
    expect(bicep).toContain("targetScope = 'subscription'");
    expect(bicep).toContain("param budgetAmount int = 1500");
    expect(bicep).toContain("threshold: 75");
    expect(bicep).toContain("thresholdType: 'Forecasted'");
    expect(bicep).toContain("param startDate string = '2027-02-01'");
    expect(bicep).toContain("871b6d14-10aa-478d-b590-94f262ecfa99");
    expect(bicep).toContain("'costCenter', 'owner', 'environment'");
    expect(bicep).toContain("name: 'meridian-contoso-move'");
    expect(bicep).not.toContain("*/ move");
  });
});
