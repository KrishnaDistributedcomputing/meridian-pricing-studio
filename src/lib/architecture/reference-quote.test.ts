import { describe, expect, it } from "vitest";
import { catalog, designBudget } from "./catalog";
import { budgetRows, componentCosts, referenceQuote, sum } from "./costs";
import type { ModelQuote } from "../cost-models/types";

function example(id: string): ModelQuote {
  const lines = designBudget(id).lines.map((line, i) => ({
    architectureRole: line.role, role: line.role, monthly: i * 11.12345, detail: "Current " + line.basis,
    service: line.service, usage: "", commitment: "PAYG", region: line.region,
  })).reverse();
  const monthly = lines.reduce((total, row) => total + row.monthly, 0);
  return { id, lines, monthly, annual: monthly * 12, upfront: 0, fingerprint: "", values: [], source: "cache", pricedAt: "2026-12-20T17:20:00Z" };
}

describe("retail charges on the interactive architecture map", () => {
  it("maps reordered prices to the correct service and reconciles every reference total", () => {
    for (const { id } of catalog) {
      const design = designBudget(id);
      const quote = example(id);
      expect(referenceQuote(design, quote)).toBe(quote);
      const rows = budgetRows(design, {}, undefined, quote);
      expect(rows[0].monthly).toBe(0);
      expect(rows[1].monthly).toBe(11.12345);
      expect(sum(rows)).toBeCloseTo(quote.monthly, 6);
      const components = componentCosts(design, rows);
      expect(components.reduce((total, node) => total + node.monthly!, 0)).toBeCloseTo(quote.monthly, 6);
    }
  });

  it("falls back to the entire snapshot for incomplete, duplicate, invalid or inconsistent rates", () => {
    const design = designBudget("private-app");
    const quote = example(design.id);
    for (const patch of [
      { id: "ai" }, { monthly: quote.monthly + 1 }, { pricedAt: "?" }, { lines: quote.lines.slice(1) },
      { annual: quote.annual + 1 }, { upfront: -1 }, { lines: quote.lines.map(line => ({ ...line, region: "wrong-site" })) },
      { lines: quote.lines.map((item, i) => i ? item : { ...item, architectureRole: quote.lines[1].architectureRole }) },
      { lines: quote.lines.map((item, i) => i ? item : { ...item, monthly: NaN }) },
    ]) {
      expect(budgetRows(design, {}, undefined, { ...quote, ...patch })).toEqual(budgetRows(design, {}));
    }
  });

  it("honours an explicit zero, flags unfinished edits and never backfills workbook amounts", () => {
    const design = designBudget("private-app");
    const quote = example(design.id);
    const id = design.lines[1].role;
    expect(budgetRows(design, { [id]: "0" }, undefined, quote)[1].monthly).toBe(0);
    expect(budgetRows(design, { [id]: "" }, undefined, quote)[1].monthly).toBeNull();
    const fromFile = budgetRows(design, {}, { [id]: "7.16" }, quote);
    expect(fromFile).toHaveLength(1);
    expect(fromFile[0].monthly).toBe(7.16);
  });
});
