import { describe, expect, it } from "vitest";
import { NEW_ESTIMATE, accountNav, appNav, appNavGroups, estimateNav, isNavActive } from "./nav";

describe("app navigation", () => {
  it("groups workspace pages by task and pins Admin and Settings to the bottom", () => {
    expect(appNavGroups("member").map((group) => group.label)).toEqual([null, "Estimates", "Capacity", "AI & cost engines", "Reference"]);
    const hrefs = ["/overview", "/assistant", "/architectures", "/calculator", "/estimates", "/studio/changes", "/capacity", "/ai", "/fabric", "/avd", "/engines", "/agents", "/demo", "/catalog", "/compare", "/guide", "/docs"];
    expect(appNav("member").map((item) => item.label)).toEqual(["Overview", "Ask Meridian", "Architecture library", "Cost modeling", "Calculator estimates", "Change requests", "Capacity requests", "AI costs", "Microsoft Fabric", "AVD costing", "Cost engines", "Connect an agent", "Product demo", "Azure Pricing by Service", "Compare VM sizes", "Pricing guide", "Documentation"]);
    expect(appNav(null).map((item) => item.href)).toEqual(hrefs);
    expect(appNav("admin").map((item) => item.href)).toEqual(hrefs);
    expect(appNav("admin").every((item) => item.hint)).toBe(true);
    expect(NEW_ESTIMATE.href).toBe("/studio");
    expect(accountNav("member").map((item) => item.label)).toEqual(["Audit trail", "Feedback", "Customers", "Organization", "Admin", "Settings"]);
    expect(accountNav("admin").map((item) => item.href)).toEqual(["/audit", "/feedback", "/customers", "/organization", "/admin", "/settings"]);
  });

  it("reserves deployment usage for platform administrators", () => {
    const link = { href: "/azure-resources" };
    expect(accountNav("admin", false)).not.toContainEqual(expect.objectContaining(link));
    expect(accountNav("member", true)).toContainEqual(expect.objectContaining(link));
    expect(isNavActive("/azure-resources", link.href)).toBe(true);
  });

  it("keeps only pricing links in the estimate sidebar and moves each other destination to More tools", () => {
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
        expect(links.map(item => item.href).sort()).toEqual([...original.map(item => item.href), "/settings#formats", "/"].sort());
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
