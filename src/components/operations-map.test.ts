import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { catalog } from "@/lib/architecture/catalog";
import { runbook } from "@/lib/architecture/runbooks";
import { costModels } from "@/lib/cost-models/catalog";
import { publicDesign } from "@/lib/architecture/public-design";
import { flowProfiles } from "@/lib/architecture/flow-profile";
import { OperationsMap, operationsDiagram } from "./operations-map";

describe("operations diagram", () => {
  it("keeps every component exactly once when the transaction order differs from the bill", () => {
    for (const { id, design } of catalog) {
      const model = costModels.find(item => item.id === id)!;
      const nodes = design.nodes.map(([label, icon, parent], i) => ({ label, icon, parent, monthly: i ? null : 0 }));
      const html = renderToStaticMarkup(createElement(OperationsMap, { model, nodes, book: runbook(id), onSelect: () => {} }));
      const entries = [...html.matchAll(/data-ops-node="cost-(\d+)"/g)].map(m => Number(m[1]));
      expect(entries.sort((a, b) => a - b)).toEqual(nodes.map((_, i) => i));
      expect(html.match(/data-ops-view=/g)).toHaveLength(5);
      expect(html.match(/No charge modeled/g)).toHaveLength(1);
      expect(html).not.toContain("USD 0.00");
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

describe("operating guide flow direction", () => {
  it.each(costModels)("routes $id through the intended callers, sources and recovery stages", model => {
    const { design, route } = publicDesign(model);
    const book = runbook(model.id);
    const nodes = design.nodes.map(([label, icon, parent]) => ({ label, icon, parent, monthly: 1 }));
    const props = { model, nodes, book, route, onSelect: () => {} };
    const map = (view: Parameters<typeof operationsDiagram>[0]) => operationsDiagram(view, props, String);
    const workload = map("workload");
    const sequence = ["source"];
    for (const [i, step] of route.steps.entries()) {
      if (step.via !== undefined) {
        const reply = workload.first.find(item => item.id === "return-" + i);
        expect(reply?.label).toBe(step.via === "source" ? route.source : nodes[step.via].label);
        expect(reply?.value).toBeUndefined();
        sequence.push("return-" + i);
      }
      sequence.push("cost-" + step.node);
    }
    expect(workload.edges.filter(edge => !edge.dependency))
      .toEqual(sequence.slice(1).map((to, index) => ({ from: sequence[index], to })));
    expect([...workload.first, ...workload.second].filter(p => p.value)).toHaveLength(nodes.length);
    for (const point of workload.second) {
      expect(workload.edges.some(edge => edge.dependency && [edge.from, edge.to].includes(point.id)), point.label).toBe(true);
    }
    for (const view of ["security", "audit", "governance"] as const) {
      const diagram = map(view);
      expect(diagram.first.map(p => p.label)).toEqual(book[view].map(([label]) => label));
      expect(diagram.edges).toEqual(book[view].map((_, i) => ({ from: view + "-" + i, to: "scope" })));
      expect(diagram.second[0].zone).toBe({ security: "Protected workload", governance: "Managed workload", audit: "Audit review" }[view]);
    }
    const recovery = map("recovery");
    expect(recovery.first[0].label).toBe(book.availability[0]);
    expect(recovery.second.map(p => p.body)).toEqual(book.recovery);
    expect(recovery.edges).toEqual([
      { from: "dr-0", to: "dr-1" }, { from: "dr-1", to: "dr-2" }, { from: "dr-2", to: "dr-3" },
    ]);
  });
});

describe("complete architectures", () => {
  it("provides a payload for every component and three directed access checks per workload", () => {
    expect(Object.keys(flowProfiles).sort()).toEqual(costModels.map(m => m.id).sort());
    for (const model of costModels) {
      const { design, route } = publicDesign(model);
      const nodes = design.nodes.map(([label, icon, parent]) => ({ label, icon, parent, monthly: 1 }));
      const book = runbook(model.id);
      const profile = flowProfiles[model.id];
      expect(profile.payloads, model.id).toHaveLength(nodes.length);
      expect(profile.payloads.every(payload => payload.trim().length > 0)).toBe(true);
      expect(profile.gates).toHaveLength(book.security.length);
      for (const [actor, target, check] of profile.gates) {
        expect(nodes[target], model.id).toBeDefined();
        expect(actor.trim() && check.trim()).toBeTruthy();
      }
      const html = renderToStaticMarkup(createElement(OperationsMap, { model, nodes, book, profile, route, onSelect: () => {} }));
      expect(html).toContain('data-ops-view="full" aria-pressed="true"');
      expect(html.match(/data-ops-view=/g)).toHaveLength(6);
      expect(html.match(/data-protects=/g)).toHaveLength(3);
      expect(html.match(/data-ops-node="cost-/g)).toHaveLength(nodes.length);
      expect(html.match(/data-ops-node="return-/g) ?? []).toHaveLength(route.steps.filter(step => step.via !== undefined).length);
      expect(html).toContain("USD " + nodes.length + ".00 / month");
      expect(html.includes("OS disk coverage")).toBe(!!model.diskScope);
    }
  });
});
