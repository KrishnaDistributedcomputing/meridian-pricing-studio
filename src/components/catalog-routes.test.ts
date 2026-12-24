import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as canonical from "@/app/(workspace)/catalog/page";
import * as vanity from "@/app/(workspace)/pricing-by-service/page";
import { CATALOG_DESCRIPTION, CATALOG_TITLE, catalogSelection } from "@/lib/catalog-links";
import { catalogRatesPath, catalogRegion, catalogVmPath } from "@/lib/catalog-region";
import { REGIONS } from "@/lib/azure/regions";
import { isNavActive } from "@/lib/nav";
import { isPublicPath, proxy } from "@/proxy";
import { PublicChrome } from "./public-chrome";
import { Shell } from "./shell";

const route = vi.hoisted(() => ({ pathname: "/catalog", pending: false, search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({}),
  useSearchParams: () => {
    if (route.pending) throw new Promise(() => {});
    return new URLSearchParams(route.search);
  },
}));

describe("service pricing entry points", () => {
  beforeEach(() => { route.search = "q=SQL+Database&region=eastus&currency=CAD"; });
  for (const [path, page] of [["/catalog", canonical], ["/pricing-by-service", vanity]] as const) {
    it("offers every Azure region without assuming a billing location on " + path, () => {
      route.pathname = path;
      route.search = "";
      const html = renderToStaticMarkup(createElement(page.default));
      expect(html).toContain('<option value="all" selected="">All Azure regions</option>');
      for (const {id} of REGIONS) expect(html).toContain('<option value="' + id + '">');
      expect(html).toContain("Choose a specific region");
      expect(html).not.toContain('role="alert"');
    });

    it("flags unsupported locations and currencies without substituting a price on " + path, () => {
      route.pathname = path;
      route.search = "region=unknown&currency=ZZZ";
      const html = renderToStaticMarkup(createElement(page.default));
      expect(html).toContain("unknown Azure region");
      expect(html).toContain("Choose a supported currency");
      expect(html).toContain('<option value="all" selected="">All Azure regions</option>');
      expect(html).not.toContain('<option selected="">USD');
    });

    it("shows regions for a shared service and quotes only in a chosen location on " + path, () => {
      route.pathname = path;
      route.search = "service=Virtual+Machines&region=all&currency=EUR";
      const browse = renderToStaticMarkup(createElement(page.default));
      expect(browse).toContain("Choose a region to see prices");
      expect(browse).toContain(">Japan East</button>");
      expect(browse).not.toContain("Loading prices");
      expect(browse).not.toContain("Request capacity");
      route.search = "service=Virtual+Machines&region=Japan+East&currency=eur";
      const priced = renderToStaticMarkup(createElement(page.default));
      expect(priced).toContain("Japan East · EUR");
      expect(priced).toContain("Loading prices");
      expect(priced).toContain("/capacity?new=1&amp;region=japaneast");
      expect(priced).not.toContain("Choose a region to see prices");
    });

    it("serves a public, uncached page without redirecting " + path, () => {
      route.pathname = path;
      expect(isPublicPath(path)).toBe(true);
      const request = new NextRequest("https://pricing.azuretools.wiki" + path + "?q=SQL", { headers: { Accept: "text/html" } });
      const response = proxy(request);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(response.headers.get("vary")).toContain("Accept");
      expect(page.dynamic).toEqual("force-dynamic");
      expect(page.metadata.alternates?.canonical).toBe("https://pricing.azuretools.wiki/catalog");
      expect(page.metadata.title).toBe(CATALOG_TITLE + " — Meridian");
      expect(page.metadata.description).toBe(CATALOG_DESCRIPTION);
      const html = renderToStaticMarkup(createElement(page.default));
      expect(html.match(/<h1>Azure Pricing by Service<\/h1>/g)).toHaveLength(1);
      expect(html).toContain(CATALOG_DESCRIPTION);
      expect(html).toContain('value="SQL Database"');
      expect(html).toMatch(/<option value="eastus" selected=""/);
      expect(html).toContain('<option selected="">CAD</option>');
      expect(catalogSelection(path, "SQL Database", "SQL Database", "eastus", "CAD"))
        .toEqual(path + "?q=SQL+Database&service=SQL+Database&region=eastus&currency=CAD");
      expect(catalogSelection(path, "SQL Database", "", "eastus", "CAD"))
        .toEqual(path + "?q=SQL+Database&region=eastus&currency=CAD");
    });

    it("keeps the same heading visible during loading on " + path, () => {
      route.pathname = path;
      route.pending = true;
      try {
        const fallback = renderToStaticMarkup(createElement(page.default));
        expect(fallback.match(/<h1>Azure Pricing by Service<\/h1>/g)).toHaveLength(1);
        expect(fallback).toContain(CATALOG_DESCRIPTION);
        expect(fallback).toContain("How Azure pricing works");
      } finally {
        route.pending = false;
      }
    });

    it("highlights both paths in the workspace on " + path, () => {
      route.pathname = path;
      const html = renderToStaticMarkup(createElement(Shell, { children: null }));
      expect(html).toContain('<span class="portal-crumb">Azure Pricing by Service</span>');
      expect(html).toMatch(/<a[^>]+aria-current="page"[^>]+href="\/pricing-by-service"/);
      expect(html).toContain('action="/pricing-by-service"');
      expect(isNavActive(path, "/catalog")).toBe(true);
      expect(isNavActive(path, "/pricing-by-service")).toBe(true);
    });
  }

  it("opens service pricing from header search, the sidebar and the mobile menu", () => {
    route.pathname = "/";
    const html = renderToStaticMarkup(createElement(PublicChrome, { children: null, onAuth: () => {} }));
    const header = html.match(/<header[^>]*>([\s\S]*?)<\/header>/)?.[1] ?? "";
    expect(header).toMatch(/<form[^>]*action="\/pricing-by-service"[^>]*method="get"/);
    expect(header).toMatch(/<input[^>]*name="q"/);
    const menus = html.match(/<nav[^>]*aria-label="Services"[^>]*>[\s\S]*?<\/nav>/g) ?? [];
    expect(menus).toHaveLength(2);
    for (const menu of menus) {
      const links = menu.replace(/<svg[\s\S]*?<\/svg>/g, "");
      expect(links.match(/href="\/pricing-by-service"/g)).toHaveLength(1);
      expect(links).toMatch(/<a[^>]*href="\/pricing-by-service"[^>]*>Azure Pricing by Service<\/a>/);
    }
  });
});

describe("catalog billing location", () => {
  it("uses a saved location only when the share link omits it", () => {
    expect(catalogRegion(null)).toEqual({id: "all", invalid: false});
    expect(catalogRegion(null, "westeurope")).toEqual({id: "westeurope", invalid: false});
    expect(catalogRegion(null, "removed")).toEqual({id: "all", invalid: false});
    expect(catalogRegion("Japan East", "westeurope")).toEqual({id: "japaneast", invalid: false});
    expect(catalogRegion("all", "westeurope")).toEqual({id: "all", invalid: false});
    expect(catalogRegion("global", "westeurope")).toEqual({id: "global", invalid: false});
    expect(catalogRegion("unknown", "westeurope")).toEqual({id: "all", invalid: true});
    expect(catalogSelection("/pricing-by-service", "", "Storage", "all", "EUR"))
      .toBe("/pricing-by-service?service=Storage&region=all&currency=EUR");
  });

  it("fetches only explicit Azure locations, including separately billed Global meters", () => {
    for (const invalid of ["all", "unknown", ""]) {
      expect(catalogRatesPath("Storage", invalid, "USD")).toBeNull();
    }
    expect(catalogRatesPath("", "westus", "USD")).toBeNull();
    expect(catalogRatesPath("Storage", "westus", "ZZZ")).toBeNull();
    for (const {id} of REGIONS) {
      expect(catalogRatesPath("SQL Database", id, "EUR", "A&B"))
        .toBe("/api/catalog/rates?service=SQL+Database&region=" + id + "&currency=EUR&product=A%26B");
    }
  });

  it("preserves the chosen market for VM comparison without treating all as a real region", () => {
    expect(catalogVmPath("Standard_D4s_v5", "uksouth", "GBP")).toBe("/vm/Standard_D4s_v5?region=uksouth&currency=GBP");
    expect(catalogVmPath("Standard_D4s_v5", "all", "CAD")).toBe("/vm/Standard_D4s_v5?currency=CAD");
  });
});
