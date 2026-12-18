import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ContactPage } from "@/components/contact-page";
import { CostSnapshot } from "@/components/cost-snapshot";
import { PrivacyPage } from "@/components/privacy-page";
import { SiteFooter } from "@/components/site-footer";
import { ComparePage } from "@/components/compare-page";
import { VmPage } from "@/components/vm-page";
import { LoginScreen } from "@/app/login/page";
import GuidePage from "@/app/(workspace)/guide/page";
import { gate, llmsTxt, markdownNotFound, prefersMarkdown } from "./negotiate";
import { releaseLine } from "@/lib/release";
import { robotsTxt, siteGraph, sitemapEntries } from "./site";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => undefined, refresh: () => undefined, push: () => undefined }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

describe("agent negotiation", () => {
  it("prefers markdown when its quality is at least html", () => {
    expect(prefersMarkdown("text/markdown")).toBe(true);
    expect(prefersMarkdown("text/html, text/markdown;q=0.9")).toBe(false);
    expect(prefersMarkdown("text/markdown, text/html;q=0.8")).toBe(true);
    expect(prefersMarkdown("text/html")).toBe(false);
  });

  it("returns markdown for public pages and a real 404 body for unknown paths", () => {
    const home = gate("/", "text/markdown", false);
    expect(home.action).toBe("markdown");
    if (home.action === "markdown") {
      expect(home.status).toBe(200);
      expect(home.body).toContain("Retail Prices");
      expect(home.body.length).toBeGreaterThan(400);
    }
    const missing = gate("/no-such-page", "text/markdown", false);
    expect(missing).toEqual({ action: "markdown", status: 404, body: markdownNotFound("/no-such-page") });
    expect(markdownNotFound("/no-such-page").length).toBeGreaterThan(40);
    expect(markdownNotFound("/missing")).toContain("/llms.txt");
    expect(markdownNotFound("/missing")).toContain("/sitemap.xml");
    expect(markdownNotFound("/missing")).toContain("/about");
    expect(gate("/no-such-page", "text/html", false).action).toBe("next");
    expect(gate("/studio", "text/html", false).action).toBe("next");
    expect(gate("/sheets", "text/html", false).action).toBe("next");
    expect(gate("/teams", "text/html", false).action).toBe("next");
    expect(gate("/admin", "text/html", false).action).toBe("next");
    expect(gate("/overview", "text/html", false).action).toBe("next");
    expect(gate("/guide", "text/html", false).action).toBe("next");
    expect(gate("/studio", "text/html", true).action).toBe("next");
    expect(gate("/sitemap.xml", "text/markdown", false).action).toBe("next");
    expect(gate("/index.md", "text/markdown", false).action).toBe("next");
  });

  it("documents when to use the studio", () => {
    const text = llmsTxt();
    expect(text).toContain("When to use Meridian (pricing.azuretools.wiki)");
    expect(text).toContain("/api/vm/");
    expect(text).toContain("/api/azure-news");
    expect(text).toContain("40+ regions");
    expect(text).toContain("[Home](https://pricing.azuretools.wiki/)");
    expect(text).toContain("[Workspace overview](https://pricing.azuretools.wiki/overview)");
    expect(text).toContain("[Homepage Markdown](https://pricing.azuretools.wiki/index.md)");
    expect(text).toContain("[About](https://pricing.azuretools.wiki/about)");
    expect(text).toContain("[Sign in](https://pricing.azuretools.wiki/login)");
    const lists = text.split("\n").filter((line) => line.startsWith("- "));
    expect(lists.length).toBeGreaterThan(10);
    expect(lists.every((line) => /^- \[[^\]]+\]\(https:\/\/pricing\.azuretools\.wiki\/[^)]*\)$/.test(line))).toBe(true);
  });
});

describe("discovery files and schema", () => {
  it("lists public urls with lastmod and points robots at the sitemap", () => {
    const entries = sitemapEntries(new Date("2026-12-17T00:00:00.000Z"));
    expect(entries.some((entry) => entry.url.endsWith("/about") && entry.lastModified.includes("2026-12-17"))).toBe(true);
    expect(entries.some((entry) => entry.url.includes("/vm/Standard_D4s_v5"))).toBe(true);
    expect(entries.some((entry) => entry.url.includes("/compare/Standard_D4s_v5-vs-Standard_D8s_v5"))).toBe(true);
    expect(robotsTxt()).toContain("Sitemap: https://pricing.azuretools.wiki/sitemap.xml");
    expect(robotsTxt()).toContain("Allow: /");
  });

  it("publishes the software version and dates", () => {
    const graph = JSON.stringify(siteGraph());
    expect(graph).toContain("Meridian — Azure Pricing Calculator & FinOps Studio");
    expect(graph).toContain("BusinessApplication");
    expect(graph).toContain("AzureTools.wiki");
    expect(graph).toContain("support@azuretools.wiki");
    expect(graph).toContain("customer support");
    expect(graph).toContain("Toronto");
    expect(graph).toContain("independent studio for Azure retail pricing");
    expect(graph).toContain("https://azuretools.wiki");
    expect(graph).toContain("SearchAction");
    expect(graph).toContain('"softwareVersion":"2.1.0"');
    expect(graph).toContain('"datePublished":"2025-05-01"');
    expect(graph).toContain('"dateModified":"2026-12-17"');
    expect(releaseLine()).toBe("v2.1.0 · Created May 2025 · Last updated Dec 17, 2026");
  });
});

describe("public html without javascript", () => {
  it("renders trust pages, the footer line, and first-paint size pages", () => {
    const contact = renderToStaticMarkup(createElement(ContactPage));
    const privacy = renderToStaticMarkup(createElement(PrivacyPage));
    expect(contact.length).toBeGreaterThan(500);
    expect(privacy.length).toBeGreaterThan(500);
    expect(contact).toContain("support@azuretools.wiki");
    expect(privacy).toContain("meridian_session");

    const footer = renderToStaticMarkup(createElement(SiteFooter));
    const appFooter = renderToStaticMarkup(createElement(SiteFooter, { variant: "app" }));
    expect(footer).toContain("v2.1.0");
    expect(footer).toContain("Created May 2025");
    expect(footer).toContain("Last updated Dec 17, 2026");
    expect(footer).toContain('href="/contact"');
    expect(footer).toContain('href="/privacy"');
    expect(appFooter).toContain("v2.1.0");
    expect(appFooter).toContain("Created May 2025");
    expect(appFooter).toContain('class="app-foot"');

    const vm = renderToStaticMarkup(createElement(VmPage, { sku: "Standard_D4s_v5" }));
    expect(vm).toContain("<h1");
    expect(vm).toContain("Standard_D4s_v5");
    expect(vm).not.toContain("Loading Standard_D4s_v5");
    expect(vm.length).toBeGreaterThan(500);

    const compare = renderToStaticMarkup(createElement(ComparePage, { pair: "Standard_D4s_v5-vs-Standard_D8s_v5" }));
    expect(compare).toContain("<h1");
    expect(compare).toContain("Standard_D8s_v5");
    expect(compare).not.toContain("Comparing");
    expect(compare.length).toBeGreaterThan(500);

    const login = renderToStaticMarkup(createElement(LoginScreen, { mode: "sign-in" }));
    expect(login).toContain("<h1");
    expect(login).toContain("v2.1.0");
    expect(login).toContain("Sign in to Meridian");
    // Provider buttons appear only once the server reports them configured, and
    // setup instructions (env var names, callback URLs) are never shown publicly.
    expect(login).not.toContain("GOOGLE_CLIENT_ID");
    expect(login).not.toContain("/api/auth/callback/");
    expect(login.length).toBeGreaterThan(500);

    const guide = renderToStaticMarkup(createElement(GuidePage));
    expect(guide).toContain("How an Azure price is built");
    expect(guide).toContain("Pick how to pay");
    expect(guide).toContain("Licences: Hybrid Benefit and Dev/Test");
    expect(guide).toContain("Costs around a VM");
    expect(guide).toContain("Agreement discount and support");
    expect(guide).toContain("learn.microsoft.com");
    expect(guide).not.toContain("$0.00<small>100% less");
    expect(guide).toContain("730");
    expect(guide).toContain("prices.azure.com");

    const snapshot = renderToStaticMarkup(createElement(CostSnapshot));
    expect(snapshot).toContain("Instant Azure Cost Snapshot");
    expect(snapshot).toContain("Standard_D4s_v5");
    expect(snapshot).toContain("Pay as you go");
    expect(snapshot).not.toContain("Loading");
  });
});
