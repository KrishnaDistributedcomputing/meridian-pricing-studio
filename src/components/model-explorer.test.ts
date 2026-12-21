import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { costModels } from "@/lib/cost-models/catalog";
import { DisplayContext } from "@/lib/display-client";
import { createDisplayFormat, defaultDisplay } from "@/lib/display-format";
import { LandingCostModels } from "./landing-cost-models";

describe("public Azure cost models", () => {
  const html = renderToStaticMarkup(createElement(LandingCostModels));
  it("publishes one clickable, machine-readable deep link per scenario without JavaScript", () => {
    expect(new Set(costModels.map((item) => item.id)).size).toBe(55);
    for (const { id } of costModels) {
      const path = "/?model=" + id + "#cost-models";
      expect(html).toContain('href="' + path + '"');
      expect(html).toContain('"url":"https://pricing.azuretools.wiki' + path + '"');
    }
    expect(html).toContain('"numberOfItems":55');
    expect(html).not.toContain("Illustrative budget");
  });

  it("groups every catalog entry once and keeps dedicated calculators out of the counts", () => {
    const sections = [...html.matchAll(/<section [^>]*aria-labelledby="models-([\w-]+)"[^>]*>([\s\S]*?)<\/section>/g)];
    const expected = { web: 8, devops: 5, compute: 7, hybrid: 5, network: 6, data: 10, "ai-apps": 8, "ai-platforms": 6 };
    expect(sections.map(([, id]) => id)).toEqual(Object.keys(expected));
    const ids = sections.flatMap(([, id, content]) => {
      const cards = [...content.matchAll(/href="\/\?model=([\w-]+)#cost-models"/g)].map(([, key]) => key);
      expect(cards).toHaveLength(expected[id as keyof typeof expected]);
      expect(content).toContain('id="models-' + id + '"');
      expect(content).toContain("<span>" + cards.length + "</span></h3>");
      return cards;
    });
    expect(ids.sort()).toEqual(costModels.map(model => model.id).sort());
    const calculators = html.match(/<nav aria-label="Detailed costing engines"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
    expect(calculators).toContain('href="/avd"');
    expect(calculators).toContain('href="/fabric"');
    expect(html).toContain('aria-label="Search cost models"');
    expect(html).toContain('role="status">55 of 55 models');
  });

  it("states the outcome and usage rules and identifies the illustrative example", () => {
    expect(html).toContain('id="pricing-mandate"');
    expect(html).toContain("controls every material step");
    expect(html).toContain("Illustrative USD rates per million tokens");
    const text = html.replace(/<[^>]*>/g, "");
    expect(text).toContain("USD 3.75");
    expect(text).toContain("USD 0.05 per reply");
  });
  it("uses the viewer's saved formats for the example and per-reply rate", () => {
    const value = createDisplayFormat({ ...defaultDisplay, locale: "de-DE", precision: "4" });
    const text = renderToStaticMarkup(createElement(DisplayContext.Provider, { value }, createElement(LandingCostModels)))
      .replace(/<[^>]*>/g, "");
    expect(text).toContain("USD 3,7500");
    expect(text).toContain("USD 0,0500 per reply");
  });
});
