import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArchitectureDemo } from "./architecture-demo";
import { ARCHITECTURES, moveDemoStep, savingsAgainstPayg } from "@/lib/demo/architectures";

describe("architecture demo", () => {
  it("renders the public walkthrough with sample figures and studio links", () => {
    const html = [0, 1, 2, 3, 4].map((initialIndex) => renderToStaticMarkup(createElement(ArchitectureDemo, { initialIndex }))).join("\n");
    expect(html).toContain("Enterprise web app + PostgreSQL");
    expect(html).toContain("Standard_D4s_v5");
    expect(html).toContain("Production AKS microservices");
    expect(html).toContain("Standard_D8s_v5");
    expect(html).toContain("Standard_NC4as_T4_v3");
    expect(html).toContain("Standard_E8s_v5");
    expect(html).toContain("sample reference estimate");
    expect(html).toContain("Back");
    expect(html).toContain("Next");
    expect(html).toContain("Step 1 of 5");
    expect(html).toContain('aria-label="Walkthrough steps"');
    expect(html).toContain("Solutions architect");
    expect(html).toContain("Pay as you go");
    expect(html).toContain("3-year");
    const optimize = renderToStaticMarkup(createElement(ArchitectureDemo, { initialIndex: 4 }));
    expect(optimize).toContain("Load into Studio");
    expect(optimize).toContain("Explore D4s v5");
    expect(optimize).toContain("Pay-As-You-Go");
    expect(optimize).toContain("1-Year Savings Plan / RI");
    expect(optimize).toContain("3-Year RI");
    expect(optimize).toContain("/studio?template=web-postgres");
  });

  it("moves with the arrow keys and prices the 3-year reservation below pay as you go", () => {
    expect(moveDemoStep(0, "ArrowLeft", 5)).toBe(0);
    expect(moveDemoStep(0, "ArrowRight", 5)).toBe(1);
    expect(moveDemoStep(4, "ArrowRight", 5)).toBe(4);
    const web = ARCHITECTURES[0];
    const savings = savingsAgainstPayg(web.lines, "ri-3");
    expect(savings.payg).toBeGreaterThan(savings.selected);
    expect(savings.delta).toBeGreaterThan(0);
    expect(savings.ratio).toBeGreaterThan(0.2);
    expect(web.templateId).toBe("web-postgres");
  });
});
