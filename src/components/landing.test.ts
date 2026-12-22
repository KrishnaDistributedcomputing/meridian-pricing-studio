import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LANDING_FAQ } from "@/lib/landing-faq";
import { costModels } from "@/lib/cost-models/catalog";
import { designBudget } from "@/lib/architecture/catalog";
import { createDisplayFormat } from "@/lib/display-format";
import { Landing } from "./landing";

const { money } = createDisplayFormat();

describe("public pricing studio", () => {
  const html = renderToStaticMarkup(Landing());

  it("renders the product and links to the design library, tools and workspace without JavaScript", () => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    for (const target of ["/assistant", "/agents", "/agents#examples", "/agents#visual-studio", "/demo", "/fabric", "/avd", "#cost-models", "/calculator", "/studio", "/architectures", "/architectures/serverless-api", "/calculator/demo",
      "/pricing-by-service", "/compare", "/ai", "/estimates", "/teams", "/capacity", "/guide", "/engines"]) {
      expect(html).toContain(`href="${target}"`);
    }
    expect(html).not.toContain('href="/sheets"');
    expect(html).not.toContain("What-if sheets");
    expect(html).toContain(`${costModels.length} animated architectures`);
    expect(html).toContain('href="#cost-models">55 cost models</a>');
    expect(html).toContain("Share quote");
    expect(html).toContain('id="cost-models"');
    expect(html).toContain("An Excel export is a snapshot");
    expect(html).toContain("Upload new version");
    expect(html).not.toContain("Refresh Azure pricing on a saved estimate");
  });

  it("uses the serverless design's actual example budget and renders the motion controls", () => {
    const sample = designBudget("serverless-api");
    expect(html).toContain("Dec 21, 2026 snapshot");
    expect(html).toContain("10M calls/mo");
    expect(sample.lines.every(line => line.monthly > 0)).toBe(true);
    const prices = [...html.matchAll(/data-service-label=""[^>]*>[^<]*<b>([^<]+)<\/b>/g)].map(match => match[1]);
    expect(prices).toEqual(sample.nodes.map(node => money(node[4].reduce((sum, amount) => sum + amount, 0), "USD")));
    expect(prices).not.toContain(money(0, "USD"));
    expect(html).toContain(sample.title);
    expect(html).toContain(money(sample.lines.reduce((sum, line) => sum + line.monthly, 0), "USD"));
    for (const [label] of sample.nodes) expect(html).toContain(label);
    expect(html.match(/data-flow-dot/g)?.length).toBeGreaterThanOrEqual(sample.nodes.length - 1);
    expect(html).toContain('aria-label="Play flow"');
  });

  it("numbers the request and return path without sequencing logs or host storage", () => {
    const path = html.match(/<ol [^>]*aria-label="API request flow"[^>]*>([\s\S]*?)<\/ol>/)?.[1] ?? "";
    const steps = [...path.matchAll(/<li [^>]*>([\s\S]*?)<\/li>/g)].map(([, step]) => step.replace(/<[^>]+>/g, ""));
    expect(steps).toEqual([
      "1Start · API client", "2API Management", "3Azure Functions",
      "4Cosmos DB", "5Back to Azure Functions", "6End · Event Hubs",
    ]);
  });

  it("shows all answers used in the homepage schema", () => {
    for (const item of LANDING_FAQ) {
      expect(html).toContain(item.question);
      expect(html).toContain(item.answer);
    }
  });
});
