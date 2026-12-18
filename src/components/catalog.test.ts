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
    expect(html).toContain("Azure service catalog");
    expect(html).toContain("Live Microsoft list prices for every Azure service");
    expect(html).toContain('aria-label="Find a service"');
    expect(html).not.toContain("Popular VM sizes");
    expect(html).not.toContain("Every service Microsoft publishes");
    expect(html).not.toContain("walks the Retail Prices");
    expect(html).toContain("<span>Family</span>");
    expect(html).toContain("<span>Region</span>");
    expect(html).toContain("<span>Currency</span>");
    expect(html).toContain("Choose a service");
  });
});
