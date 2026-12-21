import { describe, expect, it } from "vitest";
import { costModels, modelDrafts } from "../cost-models/catalog";
import { addControls } from "../cost-models/control-drafts";
import { withControls } from "../cost-models/controls";
import { locate, placeDrafts } from "../cost-models/regions";
import type { ModelQuote } from "../cost-models/types";
import { matchesQuote, quoteCsv } from "./comparison";

describe("quote integrity across retail surfaces", () => {
  it("accepts complete relocated bills and rejects wrong-site rates even when totals match", () => {
    for (const base of costModels) {
      const selected = locate(base, "japaneast", base.secondaryRegion ? "japanwest" : undefined)!;
      const values = base.inputs.map(i => i.initial);
      const { drafts, labels } = modelDrafts(base.id, values);
      placeDrafts(base, selected, drafts);
      const controls = [2, 10, 20, 1000];
      addControls(selected.region, controls, drafts, labels);
      const lines = drafts.map(draft => ({
        architectureRole: String(draft.role), role: String(draft.role), service: "Azure", detail: "",
        commitment: "PAYG", usage: "", region: String(draft.region), monthly: 1,
      })).reverse();
      const quote: ModelQuote = { id: base.id, lines, values: [...values, ...controls], source: "cache",
        monthly: lines.length, annual: lines.length * 12, upfront: 0, pricedAt: "2026-12-20T17:00:00Z", fingerprint: "example" };
      expect(matchesQuote(quote, selected, quote.values), base.id).toBe(true);
      expect(matchesQuote(quote, withControls(selected), quote.values), base.id).toBe(true);
      expect(matchesQuote(quote, base, quote.values), base.id).toBe(false);
      if (selected.diskScope) expect(quoteCsv(selected, quote)).toContain("exclude OS disks");
      expect(matchesQuote({ ...quote, annual: 0 }, selected, quote.values)).toBe(false);
      lines[0].region = "eastus";
      expect(matchesQuote(quote, selected, quote.values)).toBe(false);
    }
  });

  it("identifies VM lines without OS-eligible disks, including a Premium SSD v2 data disk", () => {
    expect(costModels.filter(m => m.diskScope)).toHaveLength(14);
    expect(costModels.find(m => m.id === "web-postgres")!.diskScope).toContain("App tier");
    expect(costModels.find(m => m.id === "three-tier")!.diskScope).not.toContain("Application tier");
  });
});
