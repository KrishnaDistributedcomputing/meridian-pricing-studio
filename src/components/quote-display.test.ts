import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { QuoteFormula } from "./quote-display";

it("retains actual quantities and positive rates when a tier has a zero rate", () => {
  const parts = [100, " × ", {rate: 0}, " + ", 8, " × ", {rate: .000012}];
  const markup = renderToStaticMarkup(createElement(QuoteFormula, {parts, currency: "USD"}));
  expect(markup).toBe("100 × no charge + 8 × USD 0.000012");
  expect(parts[2]).toEqual({rate: 0});
});
