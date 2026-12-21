import { describe, expect, it } from "vitest";
import { chapters, choices, demoCsv, demoHash, demoQuote, initialDemo, readDemo } from "./product-demo";

describe("Product demo practice rates", () => {
  it("converts CAD desktops and setup separately and reconciles the seven monthly lines in USD", () => {
    const q = demoQuote(initialDemo);
    const hosts = (730 + 9 * 220) * 0.6008 + 10 * 27.6707;
    const desktopCad = (hosts + 3000 * 0.2471 + 300) * 1.15 + 20 * 40 + 200;
    const items = [
      2 * 730 * 0.214, 2 * 19.71, 96 * 0.25 + 24 * 0.025 + 15 * 2,
      4 * 176 * 0.18, 500 * 0.023, 10 * 14, desktopCad / 1.4,
    ];
    expect(q.avd.budget).toBeCloseTo(desktopCad, 8);
    expect(q.setup).toBeCloseTo(5000 / 1.4, 8);
    expect(q.lines).toHaveLength(items.length);
    items.forEach((cost, i) => expect(q.lines[i].cost).toBeCloseTo(cost, 8));
    expect(q.monthly).toBeCloseTo(items.reduce((sum, cost) => sum + cost, 0), 8);
  });

  it("prices standard and Batch tokens separately and drops viewer seats at F64", () => {
    const q = demoQuote({ ...initialDemo, batch: 50, cached: 50, cu: 64, viewers: 475 });
    // Each half has 30M uncached, 30M cached and 7.5M output tokens.
    const standard = 30 * 0.25 + 30 * 0.025 + 7.5 * 2;
    const batch = 30 * 0.125 + 30 * 0.0125 + 7.5;
    expect(q.ai.monthly).toBeCloseTo(standard + batch, 8);
    expect(q.fabric.monthly).toBeCloseTo(64 * 176 * 0.18 + 500 * 0.023 + 2 * 14, 8);
  });

  it("keeps reservation costs flat and refreshes only the applicable hourly and disk charges", () => {
    for (const hours of [176, 730]) {
      const input = { ...initialDemo, hours, vms: 4 };
      const payg = demoQuote(input);
      const reserved = demoQuote({ ...input, reserve: 1 });
      expect(reserved.compute).toBe(400);
      expect(reserved.monthly - payg.monthly).toBeCloseTo(400 - 4 * hours * 0.214, 8);
      const updated = demoQuote({ ...input, refreshed: 1 });
      const updatedReserved = demoQuote({ ...input, reserve: 1, refreshed: 1 });
      const savings = 4 * (hours * 0.014 + 1.71);
      expect(payg.monthly - updated.monthly).toBeCloseTo(savings, 8);
      expect(payg.forecast.staged - updated.forecast.staged).toBeCloseTo(12 * savings, 8);
      expect(reserved.monthly - updatedReserved.monthly).toBeCloseTo(4 * 1.71, 8);
    }
  });

  it("charges setup once and scales only requests and AI costs during rollout", () => {
    const q = demoQuote({ ...initialDemo, ramp: 3, resolved: 90 });
    const { months, staged, full, outcomes, stagedUnit } = q.forecast;
    expect(months).toHaveLength(12);
    expect(months.slice(0, 3).map(m => m.demand)).toEqual([6000, 18000, 30000]);
    expect(months[0].staged).toBeCloseTo(q.setup + q.monthly - 0.8 * q.ai.monthly, 8);
    expect(months[1].staged).toBeCloseTo(q.monthly - 0.4 * q.ai.monthly, 8);
    expect(months[2].staged).toBeCloseTo(q.monthly, 8);
    expect(full).toBeCloseTo(12 * q.monthly + q.setup, 8);
    expect(staged).toBeCloseTo(full - 1.2 * q.ai.monthly, 8);
    expect(outcomes).toBe((6000 + 18000 + 10 * 30000) * 0.9);
    expect(stagedUnit).toBeCloseTo(staged / outcomes, 8);
    expect(demoQuote({ ...initialDemo, ramp: 1 }).forecast.saved).toBe(0);
  });

  it("covers a lost zone with the smallest quoted spare fleet and charges the extra hosts", () => {
    const q = demoQuote(initialDemo);
    expect(q.zone).toMatchObject({ remainingSeats: 48, deficit: 22, additional: 4 });
    const spare = initialDemo.spare + q.zone.additional;
    expect(demoQuote({ ...initialDemo, spare: spare - 1 }).zone.deficit).toBeGreaterThan(0);
    const safe = demoQuote({ ...initialDemo, spare });
    expect(safe.zone).toMatchObject({ remainingSeats: 72, deficit: 0, additional: 0 });
    expect(safe.monthly - q.monthly).toBeCloseTo(4 * (220 * 0.6008 + 27.6707) * 1.15 / 1.4, 8);
  });
});

describe("Product demo handoff", () => {
  it("round-trips each chapter and all non-default selections, including zero", () => {
    const values = { ...initialDemo, cached: 0 };
    for (const key of Object.keys(choices) as (keyof typeof choices)[]) {
      if (key !== "cached") values[key] = choices[key].at(-1)!;
    }
    chapters.forEach(([chapter], index) => {
      expect(demoHash(chapter, initialDemo)).toBe("#" + chapter);
      expect(readDemo(demoHash(chapter, values))).toEqual({ index, values });
    });
  });

  it("falls back for unknown chapters and rejected choices while keeping valid selections", () => {
    const invalid = "#missing?vms=-2&calls=Infinity&batch=200&spare=1.5&cu=8&resolved=0&hours=&peak=90&extra=1";
    expect(readDemo(invalid)).toEqual({ index: 0, values: { ...initialDemo, peak: 90 } });
    expect(readDemo("")).toEqual({ index: 0, values: initialDemo });
  });

  it("ignores duplicate fields and noncanonical numbers without dropping a valid zero", () => {
    const hash = "#ai?vms=0x4&hours=176&hours=365&calls=5e3&batch=050&cached=%20&cu=16.0&spare=5";
    const index = chapters.findIndex(([id]) => id === "ai");
    expect(readDemo(hash)).toEqual({ index, values: { ...initialDemo, spare: 5 } });
    expect(readDemo("#ai?cached=0")).toEqual({ index, values: { ...initialDemo, cached: 0 } });
  });

  it("exports practice labels, reconciled totals, setup and a link back to the exact scenario", () => {
    const values = { ...initialDemo, vms: 8, calls: 5000, batch: 100, refreshed: 1, ramp: 12 };
    const q = demoQuote(values);
    const rows = demoCsv(values).split("\r\n");
    expect(rows[0]).toContain('"Practice rates only","Canada Central","USD before tax"');
    for (const item of q.lines) {
      expect(rows).toContain(`"${item.label}","${item.formula}","${item.cost.toFixed(2)}"`);
    }
    expect(rows).toContain(`"Full monthly budget","","${q.monthly.toFixed(2)}"`);
    expect(rows).toContain('"One-time setup","CAD 5000 converted at CAD 1.40 per USD","3571.43"');
    expect(rows).toContain(`"First year with ramp","12 months to full volume","${q.forecast.staged.toFixed(2)}"`);
    expect(rows).toContain(`"Cost per resolution","USD","${q.forecast.stagedUnit!.toFixed(4)}"`);
    expect(rows).toContain('"Updated VM and disk rates","Yes"');
    expect(rows.at(-1)).toBe(`"Reopen practice scenario","https://pricing.azuretools.wiki/demo${demoHash("quote", values)}"`);
  });
});
