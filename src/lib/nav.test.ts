import { describe, expect, it } from "vitest";
import { accountNav, appNav, isNavActive } from "./nav";

describe("app navigation", () => {
  it("lists the workspace pages at the top and pins Admin and Settings to the bottom", () => {
    const labels = ["Overview", "Your Sheets", "Saved Estimates", "Customers", "Capacity", "Studio", "Catalog", "Pricing Guide"];
    const hrefs = ["/overview", "/sheets", "/estimates", "/customers", "/capacity", "/studio", "/catalog", "/guide"];
    expect(appNav("member").map((item) => item.label)).toEqual(labels);
    expect(appNav(null).map((item) => item.href)).toEqual(hrefs);
    expect(appNav("admin").map((item) => item.href)).toEqual(hrefs);
    expect(appNav("admin").some((item) => item.label === "People" || item.label === "Teams")).toBe(false);
    expect(accountNav("member").map((item) => item.label)).toEqual(["Feedback", "Organization", "Admin", "Settings"]);
    expect(accountNav("admin").map((item) => item.href)).toEqual(["/feedback", "/organization", "/admin", "/settings"]);
  });

  it("keeps the active item on nested studio and compare routes", () => {
    expect(isNavActive("/overview", "/overview")).toBe(true);
    expect(isNavActive("/catalog", "/overview")).toBe(false);
    expect(isNavActive("/s/sheet-1", "/studio")).toBe(true);
    expect(isNavActive("/sheets", "/sheets")).toBe(true);
    expect(isNavActive("/sheets", "/studio")).toBe(false);
    expect(isNavActive("/s/sheet-1", "/sheets")).toBe(false);
    expect(isNavActive("/settings", "/studio")).toBe(false);
    expect(isNavActive("/guide", "/guide")).toBe(true);
    expect(isNavActive("/estimates/est-1", "/estimates")).toBe(true);
    expect(isNavActive("/admin", "/admin")).toBe(true);
    expect(isNavActive("/customers", "/customers")).toBe(true);
    expect(isNavActive("/settings", "/settings")).toBe(true);
    expect(isNavActive("/teams", "/admin")).toBe(false);
    expect(isNavActive("/compare/Standard_D4s_v5-vs-Standard_D8s_v5", "/compare")).toBe(true);
  });
});
