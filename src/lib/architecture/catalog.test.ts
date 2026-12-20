import { describe, expect, it } from "vitest";
import { templateDrafts, templateList } from "../templates";
import { ARCHITECTURES, architectureTotal } from "../demo/architectures";
import { catalog, componentFor, designBudget, designFor } from "./catalog";
import { breakdown, budgetAmount, componentCosts, costCsv, sheetRows, sum, workbookRows } from "./costs";
import { blankDocument, type SheetCost } from "../pricing/types";
import { legacyServerlessRoles } from "./roles";

describe("WAF and CAF costing library", () => {
  it("maps all templates to connected designs and every draft role to one tagged cost", () => {
    expect(catalog.map(t => t.id).sort()).toEqual(templateList().map(t => t.id).sort());
    expect(catalog.length).toBeGreaterThanOrEqual(34);
    for (const { id, lines, design } of catalog) {
      const model = designBudget(id);
      const names = model.lines.map(line => line.role);
      expect(names.length, id).toBe(lines);
      expect(new Set(names).size, id).toEqual(lines);
      for (const region of ["", "westus3"]) {
        expect(names.sort(), id).toEqual(templateDrafts(id, region)!.drafts.map(d => d.role).sort());
      }
      expect(new URL(design.source).hostname).toEqual("learn.microsoft.com");
      expect(design.nodes.length).toBeGreaterThanOrEqual(3);
      design.nodes.forEach(([, , parent, roles, amounts], i) => {
        expect(i === 0 ? parent === -1 : (parent >= 0 && parent < i), id).toBe(true);
        expect(roles.length).toBe(amounts.length);
        expect(roles.length).toBeGreaterThan(0);
      });
      for (const l of model.lines) {
        expect(componentFor(id, l.role)).toEqual({ pillar: l.pillar, area: l.area, component: l.component });
        const included = (id === "landing-zone" && l.role === "Site-to-site connections") ||
          (id === "serverless-api" && ["API Management Consumption", "Functions execution time", "Functions executions", "Log Analytics ingestion"].includes(l.role));
        if (included) expect(l.monthly).toBe(0);
        else expect(l.monthly).toBeGreaterThan(0);
        expect([l.region, l.service, l.basis, l.group, l.area, l.pillar].every(v => !!v && !v.includes("undefined"))).toBe(true);
      }
      const rows = model.lines.map(l => ({ ...l, name: l.role, detail: l.basis, id: l.role }));
      for (const view of ["pillar", "area"] as const) {
        expect(breakdown(rows, design, view).reduce((n, part) => n + part.monthly, 0)).toBeCloseTo(sum(rows), 5);
      }
      expect(componentCosts(design, rows).reduce((n, node) => n + node.monthly!, 0)).toBeCloseTo(sum(rows), 5);
    }
  });
  it("keeps a prior serverless sheet attributed by its saved role including renamed rows", () => {
    const id = "serverless-api";
    const doc = blankDocument({ architectureId: id });
    const originals = [...legacyServerlessRoles.keys()];
    doc.items = originals.map((role, i) => ({ id: String(i), role: "Renamed", architectureRole: role })) as typeof doc.items;
    const cost = { lines: originals.map(() => ({ monthly: 10, unpriced: false })) } as SheetCost;
    const rows = sheetRows(doc, cost, designFor(id)!);
    expect(rows.map(row => row.node)).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
    expect(rows.map(row => row.originalRole)).toEqual(originals);
    for (const [old, current] of legacyServerlessRoles) expect(componentFor(id, old)).toEqual(componentFor(id, current));
    expect(componentFor("ai-vision", "Event Hubs Standard (2 throughput units)")?.component).toBe("Event Hubs");
  });

  it("keeps walkthroughs linked to their retail designs while allowing different commitment terms", () => {
    for (const demo of ARCHITECTURES) {
      const reference = designBudget(demo.templateId);
      expect(reference.lines.map(line => line.role).sort()).toEqual(templateDrafts(demo.templateId, "")!.drafts.map(line => line.role).sort());
      expect(architectureTotal(demo.lines, "payg")).toBeGreaterThan(0);
    }
    expect(templateDrafts("constructor", "")).toBeNull();
    expect(designFor("__proto__")).toBeUndefined();
  });
  it("distinguishes overrides, missing values and explicit zero", () => {
    expect(budgetAmount(undefined, 7)).toBe(7);
    expect(budgetAmount("0", 7)).toBe(0);
    expect(budgetAmount("4.78", 7)).toBe(4.78);
    for (const x of ["", "-1", "56.999", "Infinity", "2e3", "NaN"]) expect(budgetAmount(x, 7)).toBeNull();
  });
  it("avoids double counting charges and never fills missing workbook amounts with sample prices", () => {
    const book = { name: "Example", currency: "CAD", lines: [0, 19, 45].map((monthly, i) => ({ name: "API", id: String(i), detail: "", monthly })) };
    const assignments = { 0: { designId: "avd", node: 1 }, 1: { designId: "private-app", node: 2 } };
    const rows = workbookRows(book, assignments, "private-app");
    const design = designFor("private-app")!;
    expect(rows.map(row => row.node)).toEqual([-1, 2, -1]);
    expect(componentCosts(design, rows).map(c => c.monthly)).toEqual([null, null, 19, null, null, null]);
    expect(componentCosts(designFor("avd")!, workbookRows(book, assignments, "avd"))[1].monthly).toBe(0);
    const csv = costCsv([rows[1]], "private-app", design, "CAD", "source", { owner: "=8+1", costCenter: "Finance, CA", environment: "production" });
    expect(csv).toContain("'=8+1");
    expect(csv).toContain('"Finance, CA"');
    expect(csv).toContain("CAD,19,228");
  });
  it("maps a renamed sheet line by its original role, keeps separate additions and flags unpriced meters", () => {
    const doc = blankDocument();
    const design = designFor("private-app")!;
    doc.items = [{ id: "a", role: "Renamed", architectureRole: "App Service P1v3 Linux" }, { id: "b", role: "App Service P1v3 Linux" }] as typeof doc.items;
    const cost = { lines: [{ monthly: 20, unpriced: true }, { monthly: 30 }] } as SheetCost;
    const data = sheetRows(doc, cost, design);
    expect(data[0]).toMatchObject({ name: "Renamed", node: 1, monthly: null });
    expect(data[1]).toMatchObject({ node: -1, monthly: 30 });
  });
});
