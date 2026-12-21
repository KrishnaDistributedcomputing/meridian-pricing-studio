import { describe, expect, it } from "vitest";
import { costModels, modelDrafts } from "../cost-models/catalog";
import { addControls } from "../cost-models/control-drafts";
import { extraComponents } from "./comparison";
import { componentCosts } from "./costs";
import { publicDesign } from "./public-design";

const designs = costModels.map(model => ({ model, ...publicDesign(model) }));

function links(id: string) {
  const { design } = designs.find(d => d.model.id === id)!;
  const nodes = componentCosts(design, []);
  return nodes.flatMap(({ label, parent, reverse }) => {
    if (parent < 0) return [];
    const other = nodes[parent].label;
    return [reverse ? label + " → " + other : other + " → " + label];
  });
}

describe("direction of architecture flows", () => {
  it("keeps all 55 transaction paths consistent with requests, returns and cost dependencies", () => {
    expect(designs).toHaveLength(55);
    for (const { model, design, route } of designs) {
      const nodes = componentCosts(design, []);
      const edges = links(model.id);
      expect(edges, model.id).toHaveLength(nodes.length - 1);
      expect(nodes[0].parent).toBe(-1);
      expect(nodes[0].reverse).toBeFalsy();
      nodes.slice(1).forEach(({ parent }, i) => expect(parent >= 0 && parent <= i, model.id).toBe(true));
      const visited = new Set<number>();
      for (const [i, step] of route.steps.entries()) {
        const { node, via } = step;
        expect(nodes[node], model.id).toBeDefined();
        expect(visited.has(node), model.id).toBe(false);
        if (!i) expect(via).toBeUndefined();
        if (typeof via === "number") expect(visited.has(via), model.id).toBe(true);
        visited.add(node);
        if (!i || via === "source") continue;
        const from = via ?? route.steps[i - 1].node;
        const edge = nodes[from].label + " → " + nodes[node].label;
        // The two Cosmos DB copies each have a local AKS caller in the
        // dependency tree. The transaction additionally shows replication.
        if (model.id === "web-active-active" && node === 4) {
          expect(edge).toBe("Primary Cosmos DB → Secondary Cosmos DB");
          expect(edges).toContain("Secondary AKS → Secondary Cosmos DB");
        } else expect(edges, model.id).toContain(edge);
      }
    }
  });

  it("directs ingress, administration and diagnostics independently of billing order", () => {
    expect(links("landing-zone")).toEqual(expect.arrayContaining([
      "Site VPN → Hub firewall", "Hub firewall → Central logs", "Admin access → Central logs", "Key Vault → Central logs",
    ]));
    expect(links("branch-firewall")).toContain("VPN Gateway → Azure Firewall");
    expect(links("avd")).toContain("Admin via Bastion → Session hosts");
    expect(links("windows-migration")).toContain("Admin access → Directory");
    expect(links("file-services")).toContain("Azure Bastion → SMB file servers");
    expect(links("redis-cache")).toEqual([
      "Production B20 → Log Analytics", "Development B10 → Log Analytics", "Key Vault → Log Analytics",
    ]);
    expect(links("canada-dr")).toContain("East standby app → East SQL replica");
    expect(links("aks-prod")).toContain("User pool → System pool + fee");
    expect(links("web-active-active")).toContain("Regional gateways → Traffic monitoring");
  });

  it("preserves the landing diagram's service order and outward function branches", () => {
    expect(links("serverless-api")).toEqual([
      "API Management → Azure Functions",
      "Azure Functions → Event Hubs",
      "Azure Functions → Cosmos DB",
      "Azure Functions → Log Analytics",
      "Azure Functions → Blob Storage",
    ]);
  });

  it("returns results to the actual caller before starting the next operation", () => {
    const via = Object.fromEntries(designs.flatMap(({ model, route, design }) => {
      const returns = route.steps.flatMap(step => step.via === undefined ? [] :
        [step.via === "source" ? route.source : design.nodes[step.via][0]]);
      return returns.length ? [[model.id, returns]] : [];
    }));
    expect(via).toEqual({
      "serverless-api": ["Azure Functions"],
      ai: ["Chat application"], "ai-copilot": ["App Service"],
      "ai-docs": ["Azure Functions", "Azure Functions"], "ai-content": ["Publishing API"],
      "private-dns": ["On-premises client"],
      "file-services": ["Domain-joined workstation"], "data-platform": ["Scheduled export job"],
    });
  });

  it("routes optional controls from priced components and agrees with the retail meter list", () => {
    for (const { model, design } of designs) {
      const initial = model.inputs.map(input => input.initial);
      const roles = design.lines.map(line => line.role);
      const { drafts, labels } = modelDrafts(model.id, initial);
      const controls = [1, 10, 25, 500];
      addControls(model.region, controls, drafts, labels);
      const extra = extraComponents([...initial, ...controls], model, roles);
      expect([...roles, ...extra.map(item => item.role)].sort(), model.id).toEqual(drafts.map(d => d.role).sort());
      for (const { parent } of extra) {
        expect(design.nodes[parent], model.id).toBeDefined();
        expect(design.lines.some(line => line.node === parent), model.id).toBe(true);
      }
      if (model.id === "avd") expect(extra.some(item => item.component === "Audit logs")).toBe(false);
      if (model.id === "serverless-api") expect(extra.map(item => design.nodes[item.parent][0]))
        .toEqual(["Azure Functions", "Azure Functions", "Cosmos DB"]);
      if (model.id === "three-tier") expect(extra.map(item => design.nodes[item.parent][0]))
        .toEqual(["Application VMs", "Application VMs", "Application VMs", "Azure SQL HA"]);
    }
  });
});
