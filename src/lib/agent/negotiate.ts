import { contactParagraphs, privacyParagraphs } from "./copy";
import { ABOUT_FAQS, GUIDE_FAQS, POPULAR_COMPARE_PAIRS, POPULAR_VM_SKUS, SITE_URL, SUPPORT_EMAIL, isPrivatePath } from "./site";
import { catalog, designBudget, designFor } from "@/lib/architecture/catalog";
import { DOCS } from "@/lib/docs-index";
import { LANDING_FAQ } from "@/lib/landing-faq";
import { LEARN } from "@/lib/learn-links";
import { computeDetail, getVmSpec } from "@/lib/vm/specs";

export function mediaQuality(accept: string, type: string): number | null {
  const parts = accept.split(",").map((part) => part.trim()).filter(Boolean);
  let best: number | null = null;
  for (const part of parts) {
    const [name, ...params] = part.split(";").map((piece) => piece.trim());
    if (name.toLowerCase() !== type.toLowerCase()) continue;
    const qParam = params.find((param) => param.toLowerCase().startsWith("q="));
    const q = qParam ? Number(qParam.slice(2)) : 1;
    const quality = Number.isFinite(q) ? q : 0;
    if (best == null || quality > best) best = quality;
  }
  return best;
}

export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const markdown = mediaQuality(accept, "text/markdown");
  if (markdown == null || markdown <= 0) return false;
  const html = mediaQuality(accept, "text/html");
  if (html == null) return true;
  return markdown >= html;
}

export function isMachinePath(pathname: string): boolean {
  return pathname === "/sitemap.xml" || pathname === "/robots.txt" || pathname === "/llms.txt" || pathname === "/llms-full.txt" || pathname === "/index.md" || pathname.startsWith("/opengraph-image") || pathname === "/icon.svg" || pathname === "/favicon.ico";
}

export function markdownDocument(pathname: string): string | null {
  if (pathname === "/") return homeMarkdown();
  if (pathname === "/catalog") return catalogMarkdown();
  if (pathname === "/ai") return aiMarkdown();
  if (pathname === "/engines") return enginesMarkdown();
  if (pathname === "/docs") return ["# Meridian documentation", "",
    ...DOCS.map(doc => mdLink(doc.label, "/docs/" + doc.slug) + " — " + doc.blurb), ""].join("\n");
  if (pathname === "/architectures") return ["# Azure reference architectures", "", budgetNote, "", ...architectureLinks(), ""].join("\n");
  if (pathname.startsWith("/architectures/")) return designMarkdown(pathname.slice("/architectures/".length));
  if (pathname === "/about") return aboutMarkdown();
  if (pathname === "/guide") return guideMarkdown();
  if (pathname === "/contact") return contactMarkdown();
  if (pathname === "/privacy") return privacyMarkdown();
  if (pathname === "/llms.txt") return llmsTxt();
  if (pathname === "/llms-full.txt") return llmsFullTxt();
  if (pathname === "/compare") return compareMarkdown("Standard_D4s_v5-vs-Standard_D8s_v5");
  if (pathname.startsWith("/vm/")) return vmMarkdown(pathname.slice("/vm/".length));
  if (pathname.startsWith("/compare/")) return compareMarkdown(pathname.slice("/compare/".length));
  return null;
}

export function markdownNotFound(pathname: string): string {
  return [
    "# Page not found",
    "",
    `Meridian has no public page at \`${pathname}\`. This is an HTTP 404, not an empty success page.`,
    "",
    "Agents can continue from these public resources:",
    "",
    `- [Product map](${SITE_URL}/llms.txt)`,
    `- [Full notes](${SITE_URL}/llms-full.txt)`,
    `- [URL list](${SITE_URL}/sitemap.xml)`,
    `- [About the studio](${SITE_URL}/about)`,
    `- [Pricing guide](${SITE_URL}/guide)`,
    `- [Contact](${SITE_URL}/contact)`,
    "",
  ].join("\n");
}

export type Gate =
  | { action: "markdown"; status: number; body: string }
  | { action: "next" }
  | { action: "document"; slug: string };

export function gate(pathname: string, accept: string | null, _hasSession: boolean): Gate {
  if (prefersMarkdown(accept) && !isPrivatePath(pathname) && !pathname.startsWith("/_next") && !isMachinePath(pathname)) {
    // These static responses come from the same checked-in Markdown as the docs pages.
    if (pathname.startsWith("/docs/")) {
      const doc = DOCS.find(doc => pathname === "/docs/" + doc.slug);
      if (doc) return { action: "document", slug: doc.slug };
    }
    if (pathname.startsWith("/markdown/")) return { action: "next" };
    const body = markdownDocument(pathname);
    if (body) return { action: "markdown", status: 200, body };
    return { action: "markdown", status: 404, body: markdownNotFound(pathname) };
  }
  return { action: "next" };
}

function mdLink(title: string, path: string): string {
  return `- [${title}](${SITE_URL}${path})`;
}

const budgetNote = "The sample budgets are illustrative USD amounts. Annual run rate equals 12 monthly budgets. Check the configuration and exclusions, then request current Azure rates for your own estimate.";
const refreshNote = "On an eligible saved estimate, choose Refresh Azure pricing. Review the old and proposed monthly, annual and upfront amounts. Unmatched lines keep their saved values. Confirm to save a new version, or cancel to keep the estimate unchanged. For negotiated rates, use a new agreement export. Confirming on a what-if sheet updates that sheet in place.";
const sources = [
  `- [Microsoft Azure Retail Prices API](${LEARN.retailApi.href})`,
  `- [Microsoft Azure Pricing Calculator](${LEARN.calculator.href})`,
  "- [Azure Well-Architected Framework](https://learn.microsoft.com/en-us/azure/well-architected/)",
  "- [Microsoft Cloud Adoption Framework for Azure](https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/)",
];

const architectureLinks = () => catalog.map(({ id, design }) => mdLink(design.title, "/architectures/" + id));

function designMarkdown(id: string): string | null {
  if (!designFor(id)) return null;
  const d = designBudget(id);
  const monthly = d.lines.reduce((amount, line) => amount + line.monthly, 0);
  const cell = (text: string) => text.replaceAll("|", "\\|");
  return [
    "# " + d.title, "", d.purpose, "",
    "## Example budget", "", budgetNote, "",
    `Monthly USD ${monthly.toFixed(2)} · Annual USD ${(monthly * 12).toFixed(2)}`, "",
    "| Component | Cost item | Region | Sizing | WAF pillar | CAF focus | Monthly USD |",
    "| --- | --- | --- | --- | --- | --- | ---: |",
    ...d.lines.map(line => "| " + [line.component, line.role, line.region, line.basis, line.pillar, line.area, line.monthly.toFixed(2)].map(cell).join(" | ") + " |"), "",
    "## Well-Architected Framework review", "", d.waf, "",
    "## Cloud Adoption Framework guidance", "", d.caf, "",
    "## Cost controls and exclusions", "", d.lever, "", d.exclusions, "",
    `- [Microsoft Learn guidance](${d.source})`,
    mdLink("View this design", "/architectures/" + id), mdLink("All designs", "/architectures"), "",
  ].join("\n");
}

function catalogMarkdown() {
  return ["# Azure service pricing catalog", "",
    "Search by service or VM size. Select the region and currency, then check the product, billing unit, pricing tier and date on the matching meter. Some Azure services use multiple meters.",
    "", mdLink("Open the interactive catalog", "/catalog"), mdLink("How Azure prices work", "/guide"), sources[0], ""].join("\n");
}

function aiMarkdown() {
  return ["# Azure OpenAI cost estimator", "",
    "Set the model, region, requests per day, days per month and tokens per request. Monthly requests equal daily requests multiplied by days. Price input, cached input, output and applicable embedding tokens separately. For a rate per million tokens, multiply tokens by the rate and divide by one million.",
    "", "Signed-in users can choose Save quote on the AI costs page to keep the priced workload.",
    "", "Compare the same workload across available models. Review the assumptions for prompt caching and Batch usage. Provisioned throughput requires a separate estimate.",
    "", mdLink("Open the interactive estimator", "/ai"), mdLink("AI cost method", "/docs/ai-costs"), sources[0], ""].join("\n");
}

function enginesMarkdown() {
  return ["# Meridian cost calculations", "",
    "A calculator import records the exported estimate. A what-if sheet models Azure usage with retail rates, commitments and selected pricing assumptions.",
    "", refreshNote, "",
    "Forecasts apply growth and migration schedules to costs. Return on investment compares migration and current costs over time. Showback assigns charges to teams and business units.",
    "", mdLink("Cost calculations", "/docs/cost-engines"), mdLink("Return on investment", "/docs/roi-engine"), mdLink("AI token costs", "/docs/ai-costs"), ""].join("\n");
}

export function llmsTxt(): string {
  return [
    "# Meridian — Azure Pricing Studio",
    "",
    "> Meridian is an independent Azure pricing and FinOps tool from AzureTools.wiki. It compares regional service rates, architecture budgets and Azure Pricing Calculator estimates.",
    "",
    "## When to use Meridian (pricing.azuretools.wiki)",
    "",
    "Compare Azure VM sizes in 40+ regions, model reservations or savings plans, explore Azure OpenAI token costs and review an itemized design. Rate availability varies by service, term and region.",
    "",
    budgetNote, "",
    "Microsoft’s Azure Retail Prices API supplies public list rates. Check the currency, region, SKU, pricing date and whether a price came from cache. Actual charges depend on usage, licensing, agreements, credits and taxes. The public rates exclude customer-specific discounts.",
    "",
    "## Public tools and explanations",
    "",
    mdLink("Home", "/"),
    mdLink("20 interactive Azure cost models", "/#cost-models"),
    mdLink("Service pricing catalog", "/catalog"),
    mdLink("VM comparison", "/compare/" + POPULAR_COMPARE_PAIRS[0]),
    mdLink("Azure OpenAI token cost estimator", "/ai"),
    mdLink("Pricing guide", "/guide"),
    mdLink("How to review a price refresh", "/guide#refresh"),
    mdLink("Cost calculations", "/engines"),
    mdLink("Documentation", "/docs"),
    mdLink("Cost modeling and saved estimates", "/docs/cost-modeling"),
    mdLink("About", "/about"),
    mdLink("Contact", "/contact"),
    mdLink("Privacy", "/privacy"),
    "",
    "## Reference architectures",
    "",
    mdLink(`All ${catalog.length} designs`, "/architectures"),
    ...architectureLinks(),
    "",
    "## Microsoft sources",
    "",
    ...sources,
    "",
    "## Retrieval and access",
    "",
    "Public articles support `Accept: text/markdown`. Interactive tools return a description of the calculation in Markdown. Use the HTML page to run a comparison. Public developer endpoints such as `/api/vm/{armSkuName}` and `/api/azure-news` are rate limited. Respect the site’s robots rules for crawling.",
    "",
    "Sign in to the AI costs page to use Save quote. Saved workspaces require sign-in. Customer estimates and links containing private quote or invitation tokens are outside this public guide.",
    "",
    mdLink("Homepage Markdown", "/index.md"), mdLink("Full notes", "/llms-full.txt"), mdLink("Sitemap", "/sitemap.xml"),
    "",
    "## Optional",
    "",
    ...POPULAR_VM_SKUS.map(sku => mdLink(sku, "/vm/" + encodeURIComponent(sku))),
    ...POPULAR_COMPARE_PAIRS.slice(1).map(pair => mdLink(pair.replace("-vs-", " vs "), "/compare/" + encodeURIComponent(pair))),
    "",
  ].join("\n");
}

export function llmsFullTxt(): string {
  return [llmsTxt(), homeMarkdown(), guideMarkdown(), enginesMarkdown(), aiMarkdown(), aboutMarkdown()].join("\n");
}

function homeMarkdown(): string {
  return [
    "# Meridian — Azure Pricing Calculator & FinOps Studio", "",
    `Explore ${catalog.length} animated Azure designs, import a calculator workbook or compare services and regions. Each architecture maps components to costs, Azure Well-Architected Framework pillars and Cloud Adoption Framework guidance.`,
    "", budgetNote, "", refreshNote, "",
    "Try 20 interactive Azure cost models on the homepage. Adjust one cost driver at a time to compare monthly and annual sample budgets. For a token-based workload, use AI costs and select Save quote after signing in.", "",
    "## Pricing questions", "",
    ...LANDING_FAQ.flatMap(item => ["### " + item.question, "", item.answer, ""]),
    "## Public tools", "",
    mdLink("Interactive cost models", "/#cost-models"),
    mdLink("Architecture library", "/architectures"),
    mdLink("Service catalog", "/catalog"),
    mdLink("Compare VM sizes", "/compare/" + POPULAR_COMPARE_PAIRS[0]),
    mdLink("AI costs", "/ai"),
    mdLink("Pricing guide", "/guide"),
    mdLink("About", "/about"),
    ...sources, "",
  ].join("\n");
}

function aboutMarkdown(): string {
  return [
    "# About Meridian",
    "",
    "Meridian — Azure Pricing Studio (pricing.azuretools.wiki) is an independent FinOps workspace for Azure architects, FinOps leads, engineering managers, and Microsoft partners. It is not an official Microsoft product.",
    "",
    "## VM SKU coverage",
    "",
    "Search lists burstable B-series sizes (Standard_B1s, Standard_B1ls, Standard_B1ms, Standard_B2s, Standard_B2ms, Standard_B4ms, Standard_B8ms), Bsv2, Basv2, Bpsv2, Av2, and constrained sizes such as Standard_E4-2s_v5. Those names are labeled on the size page. Burstable sizes earn and spend CPU credits. D, E, F, M, and NC sizes are dedicated cores. Any other published armSkuName is priced with a live Retail Prices lookup. The directory is not a shortlist.",
    "",
    "## How pricing is extracted",
    "",
    "Live queries use https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview. Filters include serviceName, armRegionName, and armSkuName. currencyCode is a query parameter. NextPageLink is followed only on prices.azure.com. Meters are classified as Consumption, Reservation, Savings Plan, Spot, and Low Priority. Windows is detected when productName contains Windows.",
    "",
    "## FAQ",
    "",
    ...ABOUT_FAQS.flatMap((item) => [`### ${item.question}`, "", item.answer, ""]),
    "",
  ].join("\n");
}

function guideMarkdown(): string {
  return [
    "# Pricing guide",
    "",
    "Meridian reads Microsoft's public Retail Prices API at https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview and turns those meters into a project bill of materials. USD is the currency Microsoft publishes as authoritative. CAD, EUR, and GBP are estimated from the same API.",
    "",
    "## Refresh Azure pricing", "", refreshNote, "",
    "## Commitment and discount models",
    "",
    "Pay as you go is the hourly retail rate with no commitment. A 1-year or 3-year reserved instance is a full-term commitment locked to the size and region. A savings plan is an hourly spend commitment that can move across eligible compute. Spot and low priority are cheaper because Azure can reclaim the capacity.",
    "",
    "The December 2026 Canada Central Linux Standard_D4s_v5 example uses USD $0.214 per hour pay as you go. A 1-year reservation is $1,157 for the term. A 3-year reservation is $2,221 for the term. Savings plan rates are $0.1456484 (1 year) and $0.0976054 (3 years) per hour. Low priority is $0.0428 per hour. Microsoft's own 'up to' headlines are ceilings, often including Hybrid Benefit. Meridian uses the published meter.",
    "",
    "## Azure Hybrid Benefit",
    "",
    "Windows Server and SQL Server Software Assurance can remove the OS or SQL license from the hourly rate. Meridian switches to the Hybrid Benefit price book when Microsoft publishes one. A Linux line has no license to remove. Hybrid Benefit and Dev/Test do not stack.",
    "",
    "## Monthly formula and hours",
    "",
    "The default month is 730 hours, which is 24 times 365 divided by 12. A 10 by 5 schedule is often planned as 220 hours: 10 hours times 22 weekdays. Ten hours times 5 days times 52 weeks divided by 12 is about 216.7 hours. Burstable B-series sizes earn and spend CPU credits. The retail meter is still the hourly rate times hours. Constrained names such as Standard_E4-2s_v5 keep the parent memory profile and run fewer active vCPUs. Meridian prices the published armSkuName.",
    "",
    "## Hidden and supporting costs",
    "",
    "A VM hourly price does not include managed disks, internet egress, VNet peering, NAT Gateway, Load Balancer, Application Gateway, or Private Link. Those are separate meters. Managed disks include Standard HDD, Standard SSD, Premium SSD, Premium SSD v2, and Ultra Disk. Bandwidth is tiered. Meridian prices a supporting service when that line is added from the live catalog.",
    "",
    "## Retail list versus EA and MCA",
    "",
    "The public API is retail list, not an Enterprise Agreement or Microsoft Customer Agreement price. A sheet can apply an EA or MCA percentage from 0 to 50 on Azure usage, reservations, and savings plans. Support is added after that discount and is not discounted. If the exchange rate cannot be read, the sheet says so and does not invent one.",
    "",
    "## FAQ",
    "",
    ...GUIDE_FAQS.flatMap((item) => [`### ${item.question}`, "", item.answer, ""]),
    "",
  ].join("\n");
}

function contactMarkdown(): string {
  return ["# Contact Meridian", "", ...contactParagraphs, "", `Email: ${SUPPORT_EMAIL}`, ""].join("\n\n");
}

function privacyMarkdown(): string {
  return ["# Privacy", "", ...privacyParagraphs, ""].join("\n\n");
}

function vmMarkdown(sku: string): string | null {
  if (!/^[a-z0-9_-]{1,100}$/i.test(sku)) return null;
  const spec = getVmSpec(sku);
  return [
    `# ${spec.sku}`,
    "",
    `${spec.computeNote}. ${computeDetail(spec)}`,
    "",
    "Hardware figures marked catalog come from a curated list. Figures marked derived are series estimates, not an invoice line. Regional prices on the HTML page are loaded from the Retail Prices API.",
    "",
    "| Spec | Value | Source |",
    "| --- | --- | --- |",
    `| vCPU | ${spec.vcpus} | name |`,
    `| Memory | ${spec.memoryGiB} GiB | ${spec.memorySource} |`,
    `| Architecture | ${spec.architecture} | name |`,
    `| Temp disk | ${spec.tempDiskGiB ? `${spec.tempDiskGiB} GiB` : "None"} | ${spec.tempSource} |`,
    `| Data disks | ${spec.maxDataDisks} | ${spec.ioSource} |`,
    `| IOPS | ${spec.iops} | ${spec.ioSource} |`,
    `| Throughput | ${spec.throughputMiBps} MiB/s | ${spec.ioSource} |`,
    `| NICs | ${spec.maxNics} | ${spec.networkSource} |`,
    "",
    `HTML: ${SITE_URL}/vm/${encodeURIComponent(spec.sku)}`,
    `JSON: ${SITE_URL}/api/vm/${encodeURIComponent(spec.sku)}`,
    "",
  ].join("\n");
}

function compareMarkdown(pair: string): string | null {
  const names = pair.split("-vs-");
  if (names.length !== 2 || names.some(sku => !/^[a-z0-9_-]{1,100}$/i.test(sku))) return null;
  const [left, right] = names;
  const a = getVmSpec(left);
  const b = getVmSpec(right);
  return [
    `# ${a.sku} vs ${b.sku}`,
    "",
    "Side-by-side hardware context. Prices on the HTML page are live Linux retail rates.",
    "",
    `| Spec | ${a.sku} | ${b.sku} |`,
    "| --- | --- | --- |",
    `| Class | ${a.computeNote} | ${b.computeNote} |`,
    `| vCPU | ${a.vcpus} | ${b.vcpus} |`,
    `| Memory GiB | ${a.memoryGiB} | ${b.memoryGiB} |`,
    `| Data disks | ${a.maxDataDisks} | ${b.maxDataDisks} |`,
    `| IOPS | ${a.iops} | ${b.iops} |`,
    "",
    `${computeDetail(a)}`,
    "",
    `${computeDetail(b)}`,
    "",
  ].join("\n");
}
