import { describe, expect, it } from "vitest";
import { diagramTiers } from "@/components/cost-diagram";
import { blankDocument, type BomLine, type SheetCost } from "./pricing/types";

describe("cost diagram", () => {
  it("groups lines by group in first-seen order and totals each tier", () => {
    const line = (id: string, group: string) => ({ id, group, role: id, serviceName: "S", region: "eastus", quantity: 1 }) as unknown as BomLine;
    const doc = { ...blankDocument(), items: [line("a", "Edge"), line("b", "Data"), line("c", "Edge"), line("d", "")] };
    const cost = { lines: [{ monthly: 10 }, { monthly: 5 }, { monthly: 7 }, { monthly: 1 }] } as unknown as SheetCost;
    const tiers = diagramTiers(doc, cost);
    expect(tiers.map((tier) => [tier.name, tier.total, tier.nodes.length])).toEqual([["Edge", 17, 2], ["Data", 5, 1], ["Other", 1, 1]]);
  });
});
