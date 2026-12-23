import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { planningExamples } from "@/app/(studio)/assistant/examples";
import { scenarios, workflow, workflowTarget } from "@/lib/meridian-workflow";
import { topologies } from "./meridian-topologies";
import { AboutPage } from "./about-page";
import { isPublicPath } from "@/proxy";

describe("about page", () => {
  it("renders the public explanation and the studio links", () => {
    const html = renderToStaticMarkup(AboutPage());
    expect(html).toContain("pricing.azuretools.wiki");
    expect(html).toContain("api-version=2023-01-01-preview");
    expect(html).toContain("NextPageLink");
    expect(html).toContain("armSkuName");
    expect(html).toContain("730");
    expect(html).toContain("Hybrid Benefit");
    expect(html).toContain("90 days");
    expect(html).toContain("not an official Microsoft product");
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/guide"');
    expect(html).toContain('href="/studio"');
    expect(html).toContain('href="/login"');
    expect(html).toContain('href="/vm/Standard_D4s_v5"');
    expect(html).toContain("Standard_B1ls");
    expect(html).toContain("Standard_E4-2s_v5");
    expect(html).toContain("CPU credits");
    expect(html).toContain("Bsv2");
    expect(html).toContain("live Retail Prices");
  });

  it("renders all seven workflow stages before hydration", () => {
    const html = renderToStaticMarkup(AboutPage());
    expect(html).toContain('id="how-it-works"');
    expect(html).toContain("How Meridian works");
    expect(html).toContain("Meridian does not deploy Azure resources.");
    expect(html.match(/data-step="/g)).toHaveLength(7);
    expect(html).toContain("Costing steps");
    expect(html.match(/data-service="/g)).toHaveLength(5);
    expect(html.match(/aria-label="Circuit B to ER gateway"/g)).toHaveLength(2);
    expect(workflow.map(step => step.id)).toEqual(["workload", "design", "rates", "estimate", "calculator", "baseline", "plan"]);
    for (const step of workflow) expect(html).toContain('data-step="' + step.id + '"');
  });

  it("connects each example to the right design, public run and review steps", () => {
    expect(scenarios.map(s => s.id).sort()).toEqual(planningExamples.map(e => e.id).sort());
    for (const { id, notes } of scenarios) {
      expect(planningExamples.some(example => example.id === id)).toBe(true);
      for (const step of workflow) expect(notes[step.id].every(text => text.trim())).toBe(true);
      expect(workflowTarget("design", id)).toBe("/architectures/" + id);
      expect(workflowTarget("estimate", id)).toBe("/agents?example=" + id + "#examples");
      expect(workflowTarget("calculator", id)).toBe("https://azure.microsoft.com/en-us/pricing/calculator/");
      expect(workflowTarget("baseline", id)).toBe("/estimates");
      expect(workflowTarget("plan", id)).toBe("/assistant?example=" + id);
    }
  });

  it("provides distinct connections, component costs and regional pricing for each workload", () => {
    const expected = {
      expressroute: ["site-a", "site-b", "a-gateway", "b-gateway", "gateway-hub"],
      avd: ["users-identity", "users-broker", "hosts-broker", "hosts-profiles", "hosts-logs"],
      "serverless-api": ["client-api", "api-function", "function-state", "function-events", "function-storage", "function-logs"],
      "aks-prod": ["client-app", "app-redis", "app-disk", "app-system"],
      "ai-rag": ["client-retrieval", "retrieval-private", "private-documents", "retrieval-gpu"],
      "canada-dr": ["client-primary", "primary-database", "database-secondary", "client-standby", "standby-secondary"],
    };
    for (const { id } of scenarios) {
      const { nodes, connections } = topologies[id];
      const ids = new Set(nodes.map(n => n.id));
      expect(ids.size).toBe(nodes.length);
      expect(nodes.every(n => n.role && n.cost)).toBe(true);
      expect(connections.map(c => c.from + "-" + c.to)).toEqual(expected[id]);
      expect(connections.every(c => ids.has(c.from) && ids.has(c.to) && c.wide && c.narrow)).toBe(true);
      expect(connections.every(c => c.role.trim() && c.cost.trim())).toBe(true);
      expect(new Set(connections.map(c => c.cost)).size).toBe(connections.length);
      const sample = planningExamples.find(e => e.id === id)!;
      const rates = new URL(workflowTarget("rates", id), "https://example.org").searchParams;
      expect(rates.get("region")).toBe(sample.region);
      expect(rates.get("currency")).toBe(sample.currency);
      expect(rates.get("service")).toBe({
        expressroute: "ExpressRoute", avd: "Virtual Machines", "serverless-api": "Functions",
        "aks-prod": "Azure Kubernetes Service", "ai-rag": "Virtual Machines", "canada-dr": "Virtual Machines",
      }[id]);
    }
  });

  it("makes the customer costing sheet the next step after the draft", () => {
    expect(workflow[3].detail).toContain("customer costing sheet in Azure Pricing Calculator");
    expect(workflow[4].detail).toContain("Export");
    expect(workflow[5].detail).toContain("Upload calculator export");
    expect(workflow[5].detail).toContain("Save costing sheet");
  });

  it("stays public, while the studio still requires a session", () => {
    expect(isPublicPath("/about")).toBe(true);
    expect(isPublicPath("/studio")).toBe(false);
    expect(isPublicPath("/overview")).toBe(false);
    expect(isPublicPath("/sheets")).toBe(false);
    expect(isPublicPath("/estimates")).toBe(false);
    expect(isPublicPath("/admin")).toBe(false);
    expect(isPublicPath("/settings")).toBe(false);
    expect(isPublicPath("/guide")).toBe(true);
    expect(isPublicPath("/catalog")).toBe(true);
    expect(isPublicPath("/vm/Standard_D4s_v5")).toBe(true);
  });
});
