import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GuidePage from "@/app/(workspace)/guide/page";
import EnginesPage from "@/app/(workspace)/engines/page";
import DocsHome from "@/app/(workspace)/docs/page";
import { loadDoc } from "@/lib/docs";
import { LEARN } from "@/lib/learn-links";

describe("Azure price refresh help", () => {
  it("links from cost engines to a public comparison guide and both workspaces", () => {
    const engines = renderToStaticMarkup(createElement(EnginesPage));
    const guide = renderToStaticMarkup(createElement(GuidePage));
    expect(engines).toContain('href="/guide#refresh"');
    expect(guide).toContain('id="refresh"');
    for (const href of ["/estimates", "/sheets", LEARN.retailApi.href, LEARN.calculatorGuide.href]) {
      expect(guide).toContain(`href="${href}"`);
    }
  });

  it("renders the refresh instructions at the anchor used across the help pages", async () => {
    const model = await loadDoc("cost-modeling");
    const engines = await loadDoc("cost-engines");
    const docs = renderToStaticMarkup(await DocsHome());
    const guide = renderToStaticMarkup(createElement(GuidePage));
    for (const text of [docs, guide, engines?.html]) expect(text).toContain('href="/docs/cost-modeling#refresh-azure-pricing"');
    expect(model?.headings).toContainEqual({ id: "refresh-azure-pricing", text: "Refresh Azure pricing", level: 2 });
    expect(model?.html).toContain("new version");
    expect(model?.html).toContain("same sheet");
    expect(model?.html).toContain("negotiated");
  });
});
