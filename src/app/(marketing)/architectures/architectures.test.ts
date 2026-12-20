import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { catalog, designBudget } from "@/lib/architecture/catalog";
import { formatMoney } from "@/lib/format";
import ArchitecturesPage from "./page";
import ArchitecturePage, { generateMetadata, generateStaticParams } from "./[id]/page";

describe("public architecture library", () => {
  it("lists every reference without requiring a browser session or JavaScript", () => {
    const html = renderToStaticMarkup(ArchitecturesPage());
    expect(html).toContain("Illustrative monthly budgets in USD");
    expect(generateStaticParams()).toEqual(catalog.map(({ id }) => ({ id })));
    for (const { id } of catalog) expect(html).toContain('href="/architectures/' + id + '"');
  });

  it("serves the full public design, budget, guidance and signed-in next step for every route", async () => {
    for (const { id } of generateStaticParams()) {
      const props = { params: Promise.resolve({ id }) };
      const meta = await generateMetadata(props);
      const design = designBudget(id);
      const html = renderToStaticMarkup(await ArchitecturePage(props));
      const total = design.lines.reduce((sum, line) => sum + line.monthly, 0);
      expect(meta.alternates?.canonical).toBe("https://pricing.azuretools.wiki/architectures/" + id);
      expect(html).toContain("Illustrative budget");
      expect(html).toContain(formatMoney(total, "USD"));
      expect(html).toContain(formatMoney(total * 12, "USD"));
      expect(html.match(/data-component=/g)).toHaveLength(design.nodes.length);
      expect(html.match(/<th scope="row"/g)).toHaveLength(design.lines.length + 1);
      expect(html).toContain("Well-Architected Framework");
      expect(html).toContain("Cloud Adoption Framework");
      expect(html).toContain('href="' + design.source.replaceAll("&", "&amp;") + '"');
      expect(html).toContain('href="/calculator/' + id + '"');
      expect(html).not.toMatch(/\/api\/|\/shared\/|\/estimates\/|\/s\//);
    }
  });

  it("does not render unknown IDs as public architecture examples", async () => {
    const props = { params: Promise.resolve({ id: "prototype" }) };
    await expect(ArchitecturePage(props)).rejects.toThrow();
    await expect(generateMetadata(props)).rejects.toThrow();
  });
});
