import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { publicDesign } from "@/lib/architecture/public-design";
import { networkPlans } from "@/lib/architecture/network";
import { costModels } from "@/lib/cost-models/catalog";
import { catalog } from "@/lib/architecture/catalog";
import { createDisplayFormat } from "@/lib/display-format";
import ArchitecturesPage from "./page";
import ArchitecturePage, { generateMetadata, generateStaticParams } from "./[id]/page";

const { money } = createDisplayFormat();

// Check the actual diagram markup. Matching copy elsewhere in the operating
// guide cannot compensate for a missing or reversed network connection.
function checkNetwork(html: string, id: string, design: ReturnType<typeof publicDesign>["design"]) {
  const plan = networkPlans[id];
  expect(html, id).toContain('data-reference-update=""');
  expect(html, id).toContain('href="' + plan.update!.reference[1].replaceAll("&", "&amp;") + '"');
  expect(html, id).toContain(renderToStaticMarkup(plan.update!.validate));
  expect(plan.paths.length, id).toBeGreaterThanOrEqual(3);
  expect(html.match(/data-network-map=/g), id).toHaveLength(1);
  const map = html.split("data-network-map=")[1].split("</figure>")[0];
  const hops = [...map.matchAll(/<details[^>]*data-net-hop="(\d+)"[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)];
  expect(hops, id).toHaveLength(plan.paths.length);
  const endpoint = (node: number | string) => {
    if (typeof node === "string") return node;
    expect(design.lines.some(line => line.node === node), id + " endpoint " + node).toBe(true);
    return design.nodes[node][0];
  };
  plan.paths.forEach(([from, protocol, to, zone, rule, verify], i) => {
    const [, number, summary, expanded] = hops[i];
    expect(number).toBe(String(i + 1));
    expect(from, id).not.toBe(to);
    const [start, end] = summary.split("data-network-arrow=");
    expect(start, id).toContain(renderToStaticMarkup(endpoint(from)));
    expect(start, id).toContain(renderToStaticMarkup(protocol));
    for (const text of [endpoint(to), zone, rule]) expect(end, id).toContain(renderToStaticMarkup(text));
    expect(expanded, id).toContain(renderToStaticMarkup(verify));
  });
  const [logging, monitoring] = map.split('data-signal="Logging"')[1].split('data-signal="Monitoring"');
  for (const [panel, fields, sink] of [
    [logging, plan.logs, "Log Analytics workspace"], [monitoring, plan.monitor, "Azure Monitor action group"],
  ] as const) {
    const stages = panel.split("data-network-arrow=");
    expect(stages, id).toHaveLength(3);
    expect(stages[0], id).toContain(renderToStaticMarkup(fields[0]));
    expect(stages[1], id).toContain(renderToStaticMarkup(fields[1]));
    expect(stages[2], id).toContain(sink);
    expect(stages[2], id).toContain(renderToStaticMarkup(fields[2]));
  }
  expect(map, id).toContain(design.lines.some(line => line.service === "Log Analytics")
    ? "The bill lists log ingestion" : "Budget separately for log ingestion");
}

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
    const caption = [...html.matchAll(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/g)]
      .find(match => match[1].includes("Component dependencies"))?.[1];
    expect(caption).toContain("Traffic flow");
    expect(caption).toContain('href="/architectures/private-app#operations"');
    expect(html.match(/Explore this architecture and its operating controls/g)).toHaveLength(1);
    checkNetwork(html, "private-app", publicDesign(costModels.find(m => m.id === "private-app")!).design);
    expect(Object.keys(networkPlans).sort()).toEqual(costModels.map(m => m.id).sort());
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
      expect(html).toContain((costModels.indexOf(model) >= 40 || ["serverless-api", "branch-firewall", "landing-zone"].includes(id)) ? "Dec 21, 2026 snapshot" : "Dec 20, 2026 snapshot");
      expect(html, id).not.toMatch(/USD 0\.00(?:\s|<|$)/);
      if (id === "serverless-api") {
        expect(html).toContain('aria-pressed="true">Growth</button>');
        expect(html).toContain("10M calls generate 30M events");
      }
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
      checkNetwork(html, id, design);
      expect(html).not.toContain("Explore this architecture and its operating controls");
      const visits = route.steps.reduce((n, step) => n + (step.via === undefined ? 1 : 2), 1);
      const flow = html.split('id="operations"')[1].split('data-network-map=')[0];
      expect(flow, id).toContain("1 · Start");
      expect(flow, id).toContain(visits + " · End");
      for (const tab of ["Full architecture", "Data flow", "Security flow"]) expect(html).toContain(tab);
      expect(html.match(/data-protects=/g)).toHaveLength(3);
      for (const anchor of ["operations","security","audit","governance","recovery","scenario","costs","control-costs","control-plan","reference-design"]) {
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
