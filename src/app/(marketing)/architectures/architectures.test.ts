import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { publicDesign } from "@/lib/architecture/public-design";
import { costModels } from "@/lib/cost-models/catalog";
import { catalog } from "@/lib/architecture/catalog";
import { createDisplayFormat } from "@/lib/display-format";
import ArchitecturesPage from "./page";
import ArchitecturePage, { generateMetadata, generateStaticParams } from "./[id]/page";

const { money } = createDisplayFormat();

describe("public architecture library", () => {
  it("lists every reference without requiring a browser session or JavaScript", () => {
    const html = renderToStaticMarkup(ArchitecturesPage());
    expect(html).toContain("Monthly USD · Azure retail rates");
    expect(html.match(/data-design=/g)).toHaveLength(catalog.length);
    expect(html).toContain('aria-label="Architecture cost model"');
    for (const control of ["Traffic flow", "Open workbook", "Hub and spoke · 3D", "Web application · 3D", "Cost tags", "Edit budget", "Compare retail estimates"]) {
      expect(html).toContain(control);
    }
    expect(html).toContain('href="/calculator/private-app"');
    expect(generateStaticParams()).toEqual(costModels.map(({ id }) => ({ id })));
    for (const { id } of costModels) expect(html).toContain('href="/architectures/' + id + '"');
  });

  it("serves the full public design, budget, guidance and signed-in next step for every route", async () => {
    for (const { id } of generateStaticParams()) {
      const props = { params: Promise.resolve({ id }) };
      const meta = await generateMetadata(props);
      const model=costModels.find(item => item.id===id)!;
      const {design,route} = publicDesign(model);
      const html = renderToStaticMarkup(await ArchitecturePage(props));
      const total = design.lines.reduce((sum, line) => sum + line.monthly, 0);
      expect(meta.alternates?.canonical).toBe("https://pricing.azuretools.wiki/architectures/" + id);
      expect(html).toContain("Dec 20, 2026 snapshot");
      for (const heading of ["Workload assumptions", "Security boundary", "Storage", "High availability", "Disaster recovery"]) expect(html).toContain(heading);
      expect(html).toContain(money(total, "USD"));
      expect(html).toContain(money(total * 12, "USD"));
      expect(html).toContain("Traffic flow");
      expect(html.match(/data-component=/g)).toHaveLength(design.nodes.length);
      expect(html.match(/<th scope="row"/g)).toHaveLength(design.lines.length + 1);
      expect(html).toContain("Well-Architected Framework");
      expect(html).toContain("Cloud Adoption Framework");
      expect(html).toContain('href="' + design.source.replaceAll("&", "&amp;") + '"');
      expect(html).toContain((model.id===model.templateId ? 'href="/calculator/' : 'href="/architectures/') + model.templateId + '"');
      expect(html.match(/data-ops-view=/g)).toHaveLength(6);
      for (const tab of ["Full architecture", "Data flow", "Security flow"]) expect(html).toContain(tab);
      expect(html.match(/data-protects=/g)).toHaveLength(3);
      for (const anchor of ["operations","security","audit","governance","recovery","scenario","costs","control-costs"]) {
        expect(html.match(new RegExp('id="'+anchor+'"',"g"))).toHaveLength(1);
      }
      expect(html).toContain("Price suggested scenario");
      expect(html).toContain("Copy KQL");
      expect(html).toContain("AzureActivity");
      expect(route.steps.length).toBeGreaterThan(1);
      for(const step of route.steps) expect(design.nodes[step.node]).toBeDefined();
      expect(html).toContain('href="/?model=' + id + '#cost-models"');
      const internal = Array.from(html.matchAll(/href="([^"]+)"/g), match => new URL(match[1], "https://pricing.azuretools.wiki"));
      for (const link of internal.filter(link => link.hostname === "pricing.azuretools.wiki")) {
        expect(link.pathname).not.toMatch(/^\/(api|shared|estimates|s)\//);
      }
    }
  });

  it("does not render unknown IDs as public architecture examples", async () => {
    const props = { params: Promise.resolve({ id: "prototype" }) };
    await expect(ArchitecturePage(props)).rejects.toThrow();
    await expect(generateMetadata(props)).rejects.toThrow();
  });
});
