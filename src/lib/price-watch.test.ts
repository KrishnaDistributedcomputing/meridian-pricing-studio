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
  it("reports lines that moved at least 1%, biggest first, and ignores failed lookups", () => {
    const saved = { ...blankDocument(), items: [line("a", 0.1), line("b", 0.2), line("c", 0.3), line("d", 0.4)] };
    const fresh = [line("a", 0.1), line("b", 0.22), line("c", 0.27), line("d", 0)];
    const changes = priceChanges(saved, fresh);
    expect(changes.map((change) => change.id)).toEqual(["b", "c"]);
    expect(changes[0].pct).toBeCloseTo(10);
    expect(changes[1].pct).toBeCloseTo(-10);
  });
});
