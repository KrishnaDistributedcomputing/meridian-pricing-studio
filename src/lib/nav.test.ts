import { describe, expect, it } from "vitest";
import { NEW_ESTIMATE, accountNav, appNav, appNavGroups, estimateNav, publicNavGroups, isNavActive } from "./nav";

describe("app navigation", () => {
  it("groups workspace pages by task and pins Admin and Settings to the bottom", () => {
    expect(appNavGroups("member").map(group => group.label)).toEqual([
      "Explore", "Estimates", "Azure prices", "Workload calculators", "Planning", "Guides & help",
    ]);
    const hrefs = [
      "/#cost-models", "/architectures", "/about", "/demo", "/estimates", "/overview", "/calculator",
      "/assistant", "/catalog", "/compare", "/ai", "/fabric", "/avd", "/engines",
      "/studio/changes", "/capacity", "/agents", "/guide", "/docs",
    ];
    expect(appNav("member").map(item => item.label)).toEqual([
      "Cost models", "Architecture library", "How Meridian works", "Product demo", "Calculator estimates",
      "Overview", "Cost modeling", "Ask Meridian", "Azure Pricing by Service", "Compare VM sizes",
      "AI costs", "Microsoft Fabric", "AVD costing", "Cost engines", "Change requests",
      "Capacity requests", "Connect an agent", "Pricing guide", "Documentation",
    ]);
    expect(appNav(null).map((item) => item.href)).toEqual(hrefs);
    expect(appNav("admin").map((item) => item.href)).toEqual(hrefs);
    expect(appNav("admin").every((item) => item.hint)).toBe(true);
    expect(NEW_ESTIMATE.href).toBe("/studio");
    expect(accountNav("member").map((item) => item.label)).toEqual(["Audit trail", "Feedback", "Customers", "Organization", "Admin", "Settings"]);
    expect(accountNav("admin").map((item) => item.href)).toEqual(["/audit", "/feedback", "/customers", "/organization", "/admin", "/settings"]);
  });

  it("keeps public service groups in sync and excludes personal work for guests", () => {
    expect(publicNavGroups(true)).toEqual(appNavGroups("member"));
    const links = publicNavGroups(false).flatMap(group => group.items.map(i => i.entry ?? i.href));
    expect(new Set(links).size).toBe(links.length);
    expect(links).toEqual([
      "/#cost-models", "/architectures", "/about#how-it-works", "/demo", "/calculator", "/assistant",
      "/pricing-by-service", "/compare", "/ai", "/fabric", "/avd", "/engines", "/agents", "/guide", "/docs",
    ]);
    expect(isNavActive("/", "/", "#cost-models")).toBe(false);
    expect(isNavActive("/", "/#cost-models", "#cost-models")).toBe(true);
    expect(isNavActive("/", "/")).toBe(true);
    expect(isNavActive("/about", "/")).toBe(false);
    for (const pathname of ["/architectures/expressroute", "/about", "/pricing-by-service", "/docs", "/fabric", "/avd",
      "/vm/D4", "/compare", "/catalog", "/studio/calculator", "/demo", "/ai", "/agents", "/guide"]) {
      expect(appNav(null).filter(link => isNavActive(pathname, link.href))).toHaveLength(1);
    }
  });

  it("reserves deployment usage for platform administrators", () => {
    const link = { href: "/azure-resources" };
    expect(accountNav("admin", false)).not.toContainEqual(expect.objectContaining(link));
    expect(accountNav("member", true)).toContainEqual(expect.objectContaining(link));
    expect(isNavActive("/azure-resources", link.href)).toBe(true);
  });

  it("keeps pricing links in the estimate navigation and avoids repeating the separate Home shortcut", () => {
    for (const role of ["member", "admin"] as const) {
      for (const platformAdmin of [false, true]) {
        const { primary, more } = estimateNav(role, platformAdmin);
        const costs = primary.flatMap(group => group.items);
        expect(costs.map(item => item.href)).toEqual([
          "/estimates", "/overview", "/calculator", "/catalog", "/compare", "/ai", "/fabric", "/avd",
        ]);
        expect(costs.find(item => item.href === "/catalog")?.entry).toBe("/pricing-by-service");
        const links = [...costs, ...more.flatMap(group => group.items)];
        const original = [...appNav(role), ...accountNav(role, platformAdmin)];
        expect(links.map(item => item.href).sort()).toEqual([...original.map(item => item.href), "/settings#formats"].sort());
        expect(links.some(item => item.href === "/azure-resources")).toBe(platformAdmin);
      }
    }
  });

  it("highlights the section a nested page belongs to", () => {
    expect(isNavActive("/calculator/avd", "/calculator")).toBe(true);
    expect(isNavActive("/studio/calculator", "/calculator")).toBe(true);
    expect(isNavActive("/overview", "/overview")).toBe(true);
    expect(isNavActive("/catalog", "/overview")).toBe(false);
    expect(isNavActive("/studio", "/studio")).toBe(true);
    expect(isNavActive("/s/sheet-1", "/studio")).toBe(false);
    expect(isNavActive("/s/sheet-1", "/overview")).toBe(true);
    for (const role of [null, "admin", "member"] as const) {
      expect(appNav(role).some(item => item.href === "/sheets")).toBe(false);
    }
    expect(isNavActive("/settings", "/studio")).toBe(false);
    expect(isNavActive("/guide", "/guide")).toBe(true);
    expect(isNavActive("/estimates/est-1", "/estimates")).toBe(true);
    expect(isNavActive("/admin", "/admin")).toBe(true);
    expect(isNavActive("/customers", "/customers")).toBe(true);
    expect(isNavActive("/teams", "/admin")).toBe(false);
    expect(isNavActive("/vm/Standard_D4s_v5", "/catalog")).toBe(true);
    expect(isNavActive("/compare/Standard_D4s_v5-vs-Standard_D8s_v5", "/catalog")).toBe(false);
    expect(isNavActive("/compare/Standard_D4s_v5-vs-Standard_D8s_v5", "/compare")).toBe(true);
  });
});
