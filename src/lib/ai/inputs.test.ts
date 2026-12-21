import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AiCosts } from "@/components/ai-costs";
import { DisplayContext } from "@/lib/display-client";
import { createDisplayFormat, defaultDisplay } from "@/lib/display-format";
import { OPTIONS, validAiQuantity } from "./quote-input";

it("opens new AI workloads in the preferred currency without changing the default region", () => {
  const value = createDisplayFormat({ ...defaultDisplay, currency: "CAD" });
  const html = renderToStaticMarkup(createElement(DisplayContext.Provider, { value }, createElement(AiCosts)));
  expect(html).toMatch(/<option value="eastus" selected=""/);
  expect(html).toContain('<option selected="">CAD</option>');
});

it("offers only valid workload presets", () => {
  for (const key of Object.keys(OPTIONS) as (keyof typeof OPTIONS)[]) {
    for (const value of OPTIONS[key]) expect(validAiQuantity(key, value), key).toBe(true);
  }
});
