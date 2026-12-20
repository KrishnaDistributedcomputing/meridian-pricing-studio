import { describe, expect, it } from "vitest";
import { priceChanges } from "./price-watch";
import { blankDocument, type BomLine } from "./pricing/types";

function line(id: string, payg: number): BomLine {
  return {
    id, kind: "vm", serviceName: "Virtual Machines", serviceFamily: "Compute", role: `Line ${id}`, group: "Compute", notes: "",
    region: "eastus", quantity: 1, hoursPerMonth: 730, model: "payg", riBilling: "monthly", hybridBenefit: null, spec: "", sku: "Standard_D2s_v5",
    prices: { standard: { unit: "hour", payg } }, components: [], pricedCurrency: "USD", priceSource: "live", pricedAt: null, draft: {},
  } as BomLine;
}

describe("priceChanges", () => {
  it("reports the largest monthly changes first and ignores failed lookups", () => {
    const saved = { ...blankDocument(), items: [line("a", 0.1), line("b", 0.2), line("c", 0.3), line("d", 0.4)] };
    const fresh = [line("a", 0.1), line("b", 0.22), line("c", 0.27), { ...line("d", 0), priceSource: "unpriced" as const }];
    const changes = priceChanges(saved, fresh);
    expect(changes.map((change) => change.id)).toEqual(["b", "c"]);
    expect(changes[0].pct).toBeCloseTo(10);
    expect(changes[1].pct).toBeCloseTo(-10);
  });

  it("shows sub-percent changes, free rates, and newly available rates distinctly", () => {
    const saved = blankDocument({ eaDiscountPct: 35, items: [
      line("a", 0.1), line("b", 0.1), { ...line("c", 0), priceSource: "unpriced" },
    ] });
    const changes = priceChanges(saved, [line("a", 0.10001), line("b", 0), line("c", 0.1)]);
    expect(changes[0]).toMatchObject({ id: "b", after: 0, pct: -100 });
    expect(changes[1].pct).toBeCloseTo(0.01);
    expect(changes[1].before).toBeCloseTo(47.45);
    expect(changes[2]).toMatchObject({ id: "c", before: null, pct: null });
  });

  it("includes upfront-only reservation changes at the saved discount", () => {
    const vm = { ...line("ri", 0.2), model: "ri-3" as const, riBilling: "upfront" as const };
    const reserved = (ri3: number) => ({ ...vm, prices: { standard: { ...vm.prices.standard, ri3 } } });
    const saved = blankDocument({ eaDiscountPct: 35, items: [reserved(3500)] });
    expect(priceChanges(saved, [reserved(3200)])).toMatchObject([
      { id: "ri", before: 0, after: 0, pct: null, beforeUpfront: 2275, afterUpfront: 2080 },
    ]);
  });
});
