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
import { gate, llmsFullTxt, llmsTxt, markdownNotFound, prefersMarkdown } from "./negotiate";
import { DATE_MODIFIED, releaseLine, updatedPhrase } from "@/lib/release";
import { SITE_URL, isPrivatePath, pageMeta, siteGraph, sitemapEntries } from "./site";
import robots from "@/app/robots";
import { catalog, designBudget } from "@/lib/architecture/catalog";
import { costModels } from "@/lib/cost-models/catalog";
import { workloadReview } from "@/lib/cost-models/review";
import { apiProfiles } from "@/lib/cost-models/serverless";
import { LANDING_FAQ } from "@/lib/landing-faq";
import { DOCS } from "@/lib/docs-index";
import { GET as readDocument } from "@/app/markdown/[slug]/route";
import Home from "@/app/(marketing)/page";
import { JsonLd } from "@/components/json-ld";
import { proxy, isPublicPath } from "@/proxy";
import { NextRequest } from "next/server";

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
    expect(text).toContain("[Azure Pricing by Service](https://pricing.azuretools.wiki/catalog)");
    expect(text).toContain("[Homepage Markdown](https://pricing.azuretools.wiki/index.md)");
    expect(text).toContain("[About](https://pricing.azuretools.wiki/about)");
    expect(text).toContain("learn.microsoft.com");
    expect(text).toContain("376 cost lines across 55 designs");
    expect(text).toContain("The 15 new designs, serverless API, landing zone and branch firewall use the Dec 21, 2026 snapshot. Other designs use the Dec 20, 2026 snapshot.");
    expect(text).toContain("[55 interactive Azure cost models](https://pricing.azuretools.wiki/#cost-models)");
    expect(text).toContain("/#pricing-mandate");
    expect(text).toContain("Save quote");
    expect(text).toContain("Share quote");
    expect(text).toContain("six hours");
    const lists = text.split("\n").filter((line) => line.startsWith("- "));
    expect(lists.length).toBeGreaterThan(10);
    for (const line of lists) {
      expect(line).toMatch(/^- \[[^\]]+\]\(https:\/\/[^)]+\)$/);
      const url = new URL(line.slice(line.indexOf("](") + 2, -1));
      if (url.origin === SITE_URL) {
        expect(isPublicPath(url.pathname), url.pathname).toBe(true);
        expect(isPrivatePath(url.pathname), url.pathname).toBe(false);
      } else {
        expect(["learn.microsoft.com", "azure.microsoft.com"]).toContain(url.hostname);
      }
    }
  });

  it("links directly to every public cost model and identifies the retail snapshot", () => {
    const home = gate("/", "text/markdown", false);
    if (home.action !== "markdown") throw new Error("Missing homepage");
    expect(home.body).toContain("The 15 new designs, serverless API, landing zone and branch firewall use the Dec 21, 2026 snapshot. Other designs use the Dec 20, 2026 snapshot.");
    expect(home.body).toContain("Price consistency and transparency over price purity.");
    expect(home.body).toContain("quantities, unit rates and assumptions");
    expect(home.body).toContain("retail pricing");
    expect(home.body).toContain("read-only link");
    expect(home.body.match(/\?model=[\w-]+#cost-models/g)).toHaveLength(55);
    for (const { id, title } of costModels) {
      expect(home.body).toContain(`[${title}](${SITE_URL}/?model=${id}#cost-models)`);
    }
    for (const { id } of catalog) {
      expect(costModels.some(model => model.id === id)).toBe(true);
    }
  });
});

describe("discovery files and schema", () => {
  it("maps each public page to one canonical URL with a working Markdown representation", async () => {
    const entries = sitemapEntries();
    const paths = entries.map(entry => new URL(entry.url).pathname);
    expect(new Set(paths).size).toBe(entries.length);
    expect(entries[0].lastModified).toBe(DATE_MODIFIED);
    for (const url of ["/catalog", "/ai", "/engines", "/guide", "/docs", "/architectures", "/about", "/vm/Standard_D4s_v5",
      "/compare/Standard_D4s_v5-vs-Standard_D8s_v5", ...DOCS.map(doc => "/docs/" + doc.slug)]) expect(paths).toContain(url);
    expect(paths).not.toContain("/index.md");
    for (const { url } of entries) {
      const { pathname, origin } = new URL(url);
      expect(origin).toBe(SITE_URL);
      expect(isPublicPath(pathname), pathname).toBe(true);
      expect(isPrivatePath(pathname), pathname).toBe(false);
      const req = new NextRequest(url, { headers: { accept: "text/markdown" } });
      let res: Response = proxy(req);
      if (pathname.startsWith("/docs/")) {
        const slug = pathname.slice("/docs/".length);
        expect(res.headers.get("x-middleware-rewrite")).toBe(SITE_URL + "/markdown/" + slug);
        res = await readDocument(req, { params: Promise.resolve({ slug }) });
      }
      expect(res.status, pathname).toBe(200);
      expect(res.headers.get("vary")).toContain("Accept");
      expect(res.headers.get("link"), pathname).toBe(`<${url}>; rel="canonical"`);
      expect(res.headers.get("content-type")).toContain("text/markdown");
      expect((await res.text()).length, pathname).toBeGreaterThan(200);
    }
    const missing = await readDocument(new Request(SITE_URL), { params: Promise.resolve({ slug: "unknown" }) });
    expect(missing.status).toBe(404);
  });

  it("explains the costing sheet handoff in the About guide", () => {
    const page = gate("/about", "text/markdown", false);
    if (page.action !== "markdown") throw new Error("Missing About guide");
    expect(page.body).toContain("customer costing sheet in Azure Pricing Calculator");
    expect(page.body).toContain("https://azure.microsoft.com/en-us/pricing/calculator/");
    expect(page.body).toContain("Upload calculator export");
    for (const id of ["expressroute", "avd", "serverless-api"]) {
      expect(page.body).toContain("/architectures/" + id);
    }
  });

  it("lists every public design with its budget, assumptions and source", () => {
    const text = llmsTxt();
    const urls = sitemapEntries().map(entry => entry.url);
    const full = llmsFullTxt();
    for (const { id, design } of catalog) {
      const path = "/architectures/" + id;
      expect(urls).toContain(SITE_URL + path);
      expect(text).toContain(SITE_URL + path + ")");
      const page = gate(path, "text/markdown", false);
      if (page.action !== "markdown") throw new Error("Missing design " + id);
      const total = designBudget(id).lines.reduce((sum, line) => sum + line.monthly, 0);
      for (const part of [design.title, design.source, design.waf, design.caf, design.exclusions,
        (costModels.findIndex(m => m.id === id) >= 40 || ["serverless-api", "branch-firewall", "landing-zone"].includes(id)) ? "Dec 21, 2026 snapshot" : "Dec 20, 2026 snapshot",
        total.toFixed(2), (total * 12).toFixed(2)]) expect(page.body).toContain(part);
      for (const note of Object.values(workloadReview(id))) {
        expect(page.body).toContain(note);
        expect(full).toContain(note);
      }
      for (const note of costModels.find(model => model.id === id)!.assumptions) expect(page.body).toContain(note);
    }
    for (const path of ["/architectures/unknown", "/architectures/__proto__", "/vm/%bad", "/compare/a/b/c"]) {
      expect(gate(path, "text/markdown", false)).toMatchObject({ status: 404 });
    }
  });

  it("keeps the ExpressRoute traffic drill separate from quoted circuit capacity in both public guides", () => {
    const page = gate("/architectures/expressroute", "text/markdown", false);
    if (page.action !== "markdown") throw new Error("Missing ExpressRoute guide");
    for (const text of [page.body, llmsFullTxt()]) {
      expect(text).toContain(SITE_URL + "/architectures/expressroute#expressroute-ecmp");
      expect(text).toContain("Equal-cost multipath (ECMP)");
      expect(text).toContain("five-tuple");
      expect(text).toContain("no guaranteed 50/50 split");
      expect(text).toContain("10 Gbps per circuit");
      expect(text).toContain("retail quote uses 1 Gbps circuits and one ErGw2AZ gateway");
      expect(text).toContain("1 Gbps with ErGw2Az against 10 Gbps with ErGw3Az");
      expect(text).toContain("| Normal operation | 4 Gbps | 3 Gbps |");
      expect(text).toContain("| Link 1A down | Down | 7 Gbps |");
      expect(text).toContain("| Link 1B down | 7 Gbps | Down |");
      expect(text).toContain("| Site 1 down | Down | Down | 7 Gbps across 2A and 2B |");
      expect(text).toContain("| Site 1 restored | Active | Active |");
      for (const path of ["designing-for-high-availability-with-expressroute", "expressroute-faqs", "expressroute-about-virtual-network-gateways"]) {
        expect(text).toContain("https://learn.microsoft.com/en-us/azure/expressroute/" + path);
      }
    }
  });

  it("distinguishes ExpressRoute routing from regional app and data recovery in both public guides", () => {
    const page = gate("/architectures/expressroute", "text/markdown", false);
    if (page.action !== "markdown") throw new Error("Missing ExpressRoute guide");
    for (const text of [page.body, llmsFullTxt()]) {
      expect(text).toContain(SITE_URL + "/architectures/expressroute#expressroute-connection");
      expect(text).toContain("single Azure region even when two circuits are selected");
      expect(text).toContain("circuit 2 to the same primary account at 10.20.1.4");
      expect(text).toContain("secondary account at 10.30.1.4");
      expect(text).toContain("separate writable container");
      for (const path of ["expressroute/designing-for-disaster-recovery-with-expressroute-privatepeering",
        "site-recovery/azure-to-azure-architecture", "storage/blobs/object-replication-overview",
        "site-recovery/azure-to-azure-how-to-reprotect"]) expect(text).toContain("https://learn.microsoft.com/en-us/azure/" + path);
    }
  });

  it("publishes the serverless sizing profiles and recovery boundaries", () => {
    const page = gate("/architectures/serverless-api", "text/markdown", false);
    if (page.action !== "markdown") throw new Error("Missing serverless guide");
    for (const text of [page.body, llmsFullTxt()]) {
      for (const { name, id } of apiProfiles) expect(text).toContain(`[${name}](${SITE_URL}/?model=serverless-api&profile=${id}#cost-models)`);
      expect(text).toContain("The snapshot prices Growth in East US.");
      expect(text).toContain("10M | 3 | 30M | 1 | 800 | 25 | 15");
      expect(text).toContain("50M | 10 | 500M | 2 | 2000 | 100 | 50");
      expect(text).toContain("copies metadata only");
      expect(text).toContain("5 GB of Hot LRS");
    }
  });

  it("guards workspace and token URLs for every crawler, with no private Markdown fallback", () => {
    const rules = robots();
    expect(rules.sitemap).toBe(SITE_URL + "/sitemap.xml");
    expect(Array.isArray(rules.rules)).toBe(true);
    if (!Array.isArray(rules.rules)) throw new Error("Missing crawler rules");
    expect(rules.rules.map(rule => rule.userAgent)).toEqual(["*", "OAI-SearchBot"]);
    const pages = ["/estimates/123", "/shared/token", "/s/123/quote", "/customers", "/overview",
      "/studio", "/calculator", "/sheets", "/teams", "/admin", "/login", "/join/token", "/reset-password", "/api/shared/token/csv"];
    for (const path of pages) {
      for (const rule of rules.rules) {
        expect(rule.allow).toBe("/");
        expect(Array.isArray(rule.disallow) && rule.disallow.some(prefix => path.startsWith(prefix)), path).toBe(true);
      }
      expect(gate(path, "text/markdown", false)).toEqual({ action: "next" });
      const response = proxy(new NextRequest(SITE_URL + path, { headers: { accept: "text/markdown" } }));
      expect(response.headers.get("x-robots-tag")).toContain("noindex");
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
    const privateMeta = pageMeta({ path: "/calculator/avd", title: "Title", description: "Description" });
    expect(privateMeta.robots).toEqual({ index: false, follow: false });
    expect(privateMeta.alternates?.types).toBeUndefined();
  });

  it("keeps visible answers, JSON-LD and Markdown in sync and safely escapes JSON-LD", () => {
    const markup = renderToStaticMarkup(createElement(Home));
    const json = Array.from(markup.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g), match => JSON.parse(match[1]));
    const faq = json.find(node => node["@type"] === "FAQPage");
    const home = gate("/", "text/markdown", false);
    if (home.action !== "markdown") throw new Error("Missing homepage");
    expect(faq.mainEntity).toHaveLength(LANDING_FAQ.length);
    const text = markup.replaceAll(/<script[^>]*>.*?<\/script>/g, "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
    for (const [i, { question, answer }] of LANDING_FAQ.entries()) {
      expect(faq.mainEntity[i].name).toBe(question);
      expect(faq.mainEntity[i].acceptedAnswer.text).toBe(answer);
      expect(text).toContain(question);
      expect(text).toContain(answer);
      expect(home.body).toContain(answer);
    }
    const safe = renderToStaticMarkup(createElement(JsonLd, { data: { title: "</script><br>" } }));
    expect(safe).not.toContain("</script><br>");
    expect(safe).toContain("\\u003c/script>");
    const meta = pageMeta({ path: "/guide", title: "Title", description: "Description" });
    expect(meta.alternates?.canonical).toBe(SITE_URL + "/guide");
    expect(meta.alternates?.types?.["text/markdown"]).toBe(SITE_URL + "/guide");
    expect(meta.openGraph?.url).toBe(SITE_URL + "/guide");
    expect(meta.twitter).toMatchObject({ card: "summary_large_image" });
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
    expect(new Date(DATE_MODIFIED).toISOString().slice(0,10)).toBe(DATE_MODIFIED);
    expect(graph).toContain('"dateModified":"' + DATE_MODIFIED + '"');
    const releaseDate = new Date(DATE_MODIFIED).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
    expect(releaseLine()).toBe("v2.1.0 · Created May 2025 · Last updated "+releaseDate);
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
    expect(footer).toContain(updatedPhrase);
    expect(appFooter).toContain(updatedPhrase);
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
    expect(login).toContain('name="username"');
    expect(login).toContain('name="password"');
    expect(login).not.toContain("finish setting up this workspace");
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
