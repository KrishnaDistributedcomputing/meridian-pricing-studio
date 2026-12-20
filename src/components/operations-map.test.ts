import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { catalog } from "@/lib/architecture/catalog";
import { runbook } from "@/lib/architecture/runbooks";
import { costModels } from "@/lib/cost-models/catalog";
import { OperationsMap } from "./operations-map";

describe("operations diagram", () => {
  it("keeps every component exactly once when the transaction order differs from the bill", () => {
    for (const { id, design } of catalog) {
      const model = costModels.find(item => item.id === id)!;
      const nodes = design.nodes.map(([label, icon, parent], i) => ({ label, icon, parent, monthly: i ? null : 0 }));
      const html = renderToStaticMarkup(createElement(OperationsMap, { model, nodes, book: runbook(id), onSelect: () => {} }));
      const entries = [...html.matchAll(/data-ops-node="cost-(\d+)"/g)].map(m => Number(m[1]));
      expect(entries.sort((a, b) => a - b)).toEqual(nodes.map((_, i) => i));
      expect(html.match(/data-ops-view=/g)).toHaveLength(5);
      expect(html.match(/USD 0\.00/g)).toHaveLength(1);
      expect(html.match(/Needs price/g)).toHaveLength(nodes.length - 1);
      expect(html).toContain("Play operations flow");
    }
  });

  it("uses the supplied path for scoped cost models", () => {
    const model = costModels.find(item => item.id === "build-runners")!;
    const html = renderToStaticMarkup(createElement(OperationsMap, {
      model, nodes: [{ label: "Build agents", icon: "vm", parent: -1, monthly: 12 }],
      book: runbook(model.id), onSelect: () => {},
      route: { source: "Example pipeline", steps: [{ node: 0, boundary: "Isolated job", action: "Compile the application." }] },
    }));
    expect(html).toContain("Example pipeline");
    expect(html).toContain("Isolated job");
    expect(html).toContain("USD 12.00");
  });
});
