import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GuidePage from "@/app/(workspace)/guide/page";
import EnginesPage from "@/app/(workspace)/engines/page";
import DocsHome from "@/app/(workspace)/docs/page";
import { loadDoc } from "@/lib/docs";
import { LEARN } from "@/lib/learn-links";

describe("Azure price refresh help", () => {
  it("links from cost engines to a public comparison guide and Calculator estimates", () => {
    const engines = renderToStaticMarkup(createElement(EnginesPage));
    const guide = renderToStaticMarkup(createElement(GuidePage));
    expect(engines).toContain('href="/guide#refresh"');
    expect(guide).toContain('id="refresh"');
    for (const html of [guide, engines]) {
      expect(html).not.toContain('href="/sheets"');
      expect(html).toContain("Excel workbooks are snapshots");
      expect(html).toContain("Upload new version");
      expect(html).toContain("structured JSON estimates");
    }
    for (const href of ["/estimates", LEARN.retailApi.href, LEARN.calculatorGuide.href]) {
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
    expect(model?.html).toContain("Upload new version");
    expect(model?.html).toContain("Excel workbooks are snapshots");
    expect(model?.html).toContain("that quote in place");
    expect(model?.html).not.toContain('href="/sheets"');
    expect(model?.html).toContain("negotiated");
  });

  it("connects the public gallery, pricing guide and quote sharing instructions", async () => {
    const guide = renderToStaticMarkup(createElement(GuidePage));
    const model = await loadDoc("cost-modeling");
    expect(guide).toContain('href="/docs/cost-modeling#customize-and-share-a-cost-model"');
    expect(model?.headings).toContainEqual({ id: "customize-and-share-a-cost-model", text: "Customize and share a cost model", level: 2 });
    for (const text of [guide, model?.html]) {
      expect(text).toContain('href="/#cost-models"');
      expect(text).toContain("Save quote");
      expect(text).toContain("Share quote");
      expect(text).toContain("six hours");
      expect(text).toContain("90 days");
      expect(text).toContain("Dec 20–21, 2026 snapshot");
      expect(text).toContain('href="/architectures/serverless-api#serverless-guide"');
      expect(text).toContain("High traffic");
    }
  });
});
