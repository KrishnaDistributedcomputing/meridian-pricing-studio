import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Landing } from "./landing";

describe("landing", () => {
  it("keeps a centered hero and sends each action to its own page", () => {
    const html = renderToStaticMarkup(Landing());
    expect(html).toContain("Azure pricing, structured.");
    expect(html).not.toContain("Standard_D4s_v5");
    expect(html).toContain('href="/studio"');
    expect(html).toContain(">Start an estimate<");
    expect(html).toContain('href="/catalog"');
    expect(html).toContain(">Browse Catalog<");
    expect(html).toContain('href="/estimates"');
    expect(html).toContain('href="/guide"');
    expect(html).toContain("Live Retail Pricing");
    expect(html).toContain("Sheets &amp; Calculator Exports");
    expect(html).toContain("Reservations &amp; Team Governance");
  });
});
