import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { planningExamples } from "@/app/(studio)/assistant/examples";
import { scenarios, workflow, workflowTarget } from "@/lib/meridian-workflow";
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
    expect(workflow.map(step => step.id)).toEqual(["workload", "design", "rates", "estimate", "calculator", "baseline", "plan"]);
    for (const step of workflow) expect(html).toContain('data-step="' + step.id + '"');
  });

  it("connects each example to the right design, public run and review steps", () => {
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
