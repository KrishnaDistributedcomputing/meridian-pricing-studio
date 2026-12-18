import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Catalog } from "./catalog";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => undefined, refresh: () => undefined, push: () => undefined }),
  usePathname: () => "/catalog",
}));

describe("catalog page", () => {
  it("uses plain catalog copy and a search toolbar", () => {
    const html = renderToStaticMarkup(createElement(Catalog));
    expect(html).toContain("Azure Service Catalog");
    expect(html).toContain("Browse Azure service families, services, and products synced from the Microsoft Retail Prices API.");
    expect(html).toContain("Search services, products, or SKUs");
    expect(html).not.toContain("Popular VM sizes");
    expect(html).not.toContain("Every service Microsoft publishes");
    expect(html).not.toContain("walks the Retail Prices");
    expect(html).toContain('aria-label="Region"');
    expect(html).toContain('aria-label="Currency"');
  });
});
