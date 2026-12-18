import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AboutPage } from "./about-page";
import { isPublicPath } from "@/proxy";

describe("about page", () => {
  it("renders the public explanation and the studio links", () => {
    const html = renderToStaticMarkup(AboutPage());
    expect(html).toContain("pricing.azuretools.wiki");
    expect(html).toContain("api-version=2023-01-01-preview");
    expect(html).toContain("NextPageLink");
    expect(html).toContain("armSkuName");
    expect(html).toContain("730");
    expect(html).toContain("Hybrid Benefit");
    expect(html).toContain("90 days");
    expect(html).toContain("not an official Microsoft product");
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/guide"');
    expect(html).toContain('href="/studio"');
    expect(html).toContain('href="/login"');
    expect(html).toContain('href="/vm/Standard_D4s_v5"');
    expect(html).toContain("Standard_B1ls");
    expect(html).toContain("Standard_E4-2s_v5");
    expect(html).toContain("CPU credits");
    expect(html).toContain("Bsv2");
    expect(html).toContain("live Retail Prices");
  });

  it("stays public, while the studio still requires a session", () => {
    expect(isPublicPath("/about")).toBe(true);
    expect(isPublicPath("/studio")).toBe(false);
    expect(isPublicPath("/overview")).toBe(false);
    expect(isPublicPath("/sheets")).toBe(false);
    expect(isPublicPath("/estimates")).toBe(false);
    expect(isPublicPath("/admin")).toBe(false);
    expect(isPublicPath("/settings")).toBe(false);
    expect(isPublicPath("/guide")).toBe(true);
    expect(isPublicPath("/catalog")).toBe(true);
    expect(isPublicPath("/vm/Standard_D4s_v5")).toBe(true);
  });
});
