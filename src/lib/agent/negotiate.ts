import { contactParagraphs, privacyParagraphs } from "./copy";
import { ABOUT_FAQS, GUIDE_FAQS, POPULAR_COMPARE_PAIRS, POPULAR_VM_SKUS, SITE_URL, SUPPORT_EMAIL } from "./site";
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

export function isAppPath(pathname: string): boolean {
  return pathname === "/studio" || pathname.startsWith("/studio/") || pathname === "/sheets" || pathname.startsWith("/sheets/") || pathname === "/catalog" || pathname.startsWith("/catalog/") || pathname === "/settings" || pathname.startsWith("/settings/") || pathname === "/teams" || pathname.startsWith("/teams/") || pathname === "/estimates" || pathname.startsWith("/estimates/") || pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/s/");
}

export function isMachinePath(pathname: string): boolean {
  return pathname === "/sitemap.xml" || pathname === "/robots.txt" || pathname === "/llms.txt" || pathname === "/llms-full.txt" || pathname === "/index.md" || pathname.startsWith("/opengraph-image") || pathname === "/icon.svg" || pathname === "/favicon.ico";
}

export function markdownDocument(pathname: string): string | null {
  if (pathname === "/") return homeMarkdown();
  if (pathname === "/overview") return overviewMarkdown();
  if (pathname === "/about") return aboutMarkdown();
  if (pathname === "/guide") return guideMarkdown();
  if (pathname === "/contact") return contactMarkdown();
  if (pathname === "/privacy") return privacyMarkdown();
  if (pathname === "/login") return loginMarkdown();
  if (pathname === "/reset-password") return resetMarkdown();
  if (pathname === "/llms.txt") return llmsTxt();
  if (pathname === "/llms-full.txt") return llmsFullTxt();
  if (pathname === "/compare") return compareMarkdown("Standard_D4s_v5-vs-Standard_D8s_v5");
  if (pathname.startsWith("/vm/")) return vmMarkdown(decodeURIComponent(pathname.slice("/vm/".length)));
  if (pathname.startsWith("/compare/")) {
    const pair = decodeURIComponent(pathname.slice("/compare/".length));
    return compareMarkdown(pair) ?? `# Compare sizes\n\n\`${pair}\` is not a pair of the form Standard_D4s_v5-vs-Standard_D8s_v5.\n\nTry ${SITE_URL}/compare/Standard_D4s_v5-vs-Standard_D8s_v5.\n`;
  }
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
  | { action: "login" };

export function gate(pathname: string, accept: string | null, _hasSession: boolean): Gate {
  if (prefersMarkdown(accept) && !pathname.startsWith("/api") && !pathname.startsWith("/_next") && !isMachinePath(pathname)) {
    const body = markdownDocument(pathname);
    if (body) return { action: "markdown", status: 200, body };
    if (!isAppPath(pathname)) return { action: "markdown", status: 404, body: markdownNotFound(pathname) };
  }
  return { action: "next" };
}

export function isPublicDocument(pathname: string): boolean {
  return pathname === "/" || pathname === "/overview" || pathname === "/about" || pathname === "/guide" || pathname === "/contact" || pathname === "/privacy" || pathname === "/login" || pathname === "/reset-password";
}

function mdLink(title: string, path: string): string {
  return `- [${title}](${SITE_URL}${path})`;
}

export function llmsTxt(): string {
  const vms = POPULAR_VM_SKUS.map((sku) => mdLink(sku, `/vm/${encodeURIComponent(sku)}`)).join("\n");
  const compares = POPULAR_COMPARE_PAIRS.map((pair) => mdLink(pair.replace("-vs-", " vs "), `/compare/${encodeURIComponent(pair)}`)).join("\n");
  return [
    "# Meridian — Azure Pricing Studio",
    "",
    "> Meridian at pricing.azuretools.wiki prices Azure virtual machines, reservations, savings plans, and project bills of materials from Microsoft's public Retail Prices API.",
    "",
    "## When to use Meridian (pricing.azuretools.wiki)",
    "",
    "Use Meridian to price Azure virtual machines across 40+ regions from Microsoft's public retail list, to compare pay as you go, 1-year and 3-year reserved instances, savings plans, and Spot, and to size a project bill of materials that includes compute, disks, databases, Kubernetes, and egress. It also describes VM disk and network limits, including burstable B-series, Bsv2, Basv2, Bpsv2, Av2, and constrained vCPU sizes such as Standard_E4-2s_v5.",
    "",
    "Do not use Meridian as an official Microsoft invoice. Retail list prices differ from an Enterprise Agreement, a Microsoft Customer Agreement, a CSP price, credits, and tax.",
    "",
    "Send `Accept: text/markdown` to a public page for a Markdown body with `Content-Type: text/markdown` and `Vary: Accept`. The pattern `/api/vm/{armSkuName}` returns regional retail rates. `/api/azure-news` returns the Azure update feed and the costing library.",
    "",
    "## Public pages",
    "",
    mdLink("Home", "/"),
    mdLink("Workspace overview", "/overview"),
    mdLink("Homepage Markdown", "/index.md"),
    mdLink("About", "/about"),
    mdLink("Pricing guide", "/guide"),
    mdLink("Contact", "/contact"),
    mdLink("Privacy", "/privacy"),
    mdLink("Sign in", "/login"),
    mdLink("Full notes", "/llms-full.txt"),
    mdLink("Sitemap", "/sitemap.xml"),
    "",
    "### Popular size pages",
    "",
    vms,
    "",
    "### Popular comparisons",
    "",
    compares,
    "",
    `Support: ${SUPPORT_EMAIL}`,
    "",
  ].join("\n");
}

export function llmsFullTxt(): string {
  return [
    llmsTxt(),
    "## How a price is read",
    "",
    "Meridian queries https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview with currencyCode, meterRegion primary, and an OData $filter on serviceName, armRegionName, and armSkuName. It follows NextPageLink only while the link stays on prices.azure.com.",
    "",
    "Consumption is pay as you go. Reservation prices are the full 1-year or 3-year term, divided by 12 or 36 for a month and by 8,760 or 26,280 for an hour. Savings plan rates are hourly rates nested on the consumption meter. Spot and low priority are named consumption meters. A product name containing Windows is the Windows meter. The other product is Linux.",
    "",
    "The default month is 730 hours. Burstable B-series sizes use CPU credits. D, E, F, M, and NC sizes are dedicated cores. Constrained names such as Standard_E4-2s_v5 keep the parent size's memory profile and run fewer active vCPUs.",
    "",
    "## Trust",
    "",
    `- [About](${SITE_URL}/about)`,
    `- [Contact](${SITE_URL}/contact)`,
    `- [Privacy](${SITE_URL}/privacy)`,
    `- [Sitemap](${SITE_URL}/sitemap.xml)`,
    "",
  ].join("\n");
}

function homeMarkdown(): string {
  return [
    "# Meridian — Azure Pricing Calculator & FinOps Studio",
    "",
    "Azure pricing, structured. Model multi-resource Azure bills of material with live Microsoft Retail Prices, compare regions and reservations, and archive Azure Pricing Calculator exports.",
    "",
    "## What you can do",
    "",
    "- Live Azure retail pricing for pay as you go, reservations, and savings plans.",
    "- Pricing sheets and saved estimates, including an Azure Pricing Calculator export.",
    "- Region, reservation, and team views for sizes, sheets, and shared quotes.",
    "",
    "## Sample reference",
    "",
    "Canada Central Linux Standard_D4s_v5, from the pricing guide snapshot: $0.214 per hour pay as you go. A 1-year reservation is $1,157 for the term. A 3-year reservation is $2,221 for the term. Opening the size in the explorer reloads the live regional meters.",
    "",
    "## Continue",
    "",
    `- [About](${SITE_URL}/about)`,
    `- [Pricing guide](${SITE_URL}/guide)`,
    `- [Contact](${SITE_URL}/contact)`,
    `- [Privacy](${SITE_URL}/privacy)`,
    `- [D4s v5](${SITE_URL}/vm/Standard_D4s_v5)`,
    `- [D4s v5 vs D8s v5](${SITE_URL}/compare/Standard_D4s_v5-vs-Standard_D8s_v5)`,
    "",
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

function overviewMarkdown(): string {
  return [
    "# Workspace overview",
    "",
    "The workspace overview stays inside the Meridian app navigation. Quick launch opens Studio, the catalog, a size comparison, and the pricing guide. Sample architectures load a starting bill of materials.",
    "",
    `- [Your sheets](${SITE_URL}/sheets)`,
    `- [Studio](${SITE_URL}/studio)`,
    `- [Catalog](${SITE_URL}/catalog)`,
    `- [Admin](${SITE_URL}/admin)`,
    `- [Pricing guide](${SITE_URL}/guide)`,
    `- [Public home](${SITE_URL}/)`,
    "",
  ].join("\n");
}

function guideMarkdown(): string {
  return [
    "# Pricing guide",
    "",
    "Meridian reads Microsoft's public Retail Prices API at https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview and turns those meters into a project bill of materials. USD is the currency Microsoft publishes as authoritative. CAD, EUR, and GBP are estimated from the same API.",
    "",
    "## Commitment and discount models",
    "",
    "Pay as you go is the hourly retail rate with no commitment. A 1-year or 3-year reserved instance is a full-term commitment locked to the size and region. A savings plan is an hourly spend commitment that can move across eligible compute. Spot and low priority are cheaper because Azure can reclaim the capacity.",
    "",
    "Canada Central Linux Standard_D4s_v5, from the pricing guide snapshot: $0.214 per hour pay as you go. A 1-year reservation is $1,157 for the term. A 3-year reservation is $2,221 for the term. Savings plan rates are $0.1456484 (1 year) and $0.0976054 (3 years) per hour. Low priority is $0.0428 per hour. Microsoft's own 'up to' headlines are ceilings, often including Hybrid Benefit. Meridian uses the published meter.",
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

function loginMarkdown(): string {
  return [
    "# Sign in to Meridian",
    "",
    "Create an account or sign in to open the pricing studio, save sheets, and share read-only quotes. Continue with Google or Continue with Microsoft starts OAuth when that provider is configured. Passwords are at least 12 characters. A reset link expires in 30 minutes and works once.",
    "",
    `${SITE_URL}/login`,
    "",
  ].join("\n");
}

function resetMarkdown(): string {
  return [
    "# Reset a Meridian password",
    "",
    "A password reset link is single-use and expires 30 minutes after it is issued. Finishing the reset ends existing sessions and opens a new one.",
    "",
  ].join("\n");
}

function vmMarkdown(sku: string): string | null {
  if (!sku) return null;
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
  const [left, right] = pair.split("-vs-");
  if (!left || !right) return null;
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
