import { azureCalculator, scenarios, workflow } from "@/lib/meridian-workflow";
import { contactParagraphs, privacyParagraphs } from "./copy";
import { ABOUT_FAQS, GUIDE_FAQS, POPULAR_COMPARE_PAIRS, POPULAR_VM_SKUS, SITE_URL, SUPPORT_EMAIL, isPrivatePath } from "./site";
import { publicDesign } from "@/lib/architecture/public-design";
import { runbook } from "@/lib/architecture/runbooks";
import { updates } from "@/lib/architecture/reference";
import { snapshotDay } from "@/lib/architecture/snapshot";
import { CATALOG_DESCRIPTION, CATALOG_TITLE, CATALOG_ENTRY } from "@/lib/catalog-links";
import { costModels } from "@/lib/cost-models/catalog";
import { workloadReview } from "@/lib/cost-models/review";
import { apiProfiles, defaultApiProfile } from "@/lib/cost-models/serverless";
import { DOCS } from "@/lib/docs-index";
import { createDisplayFormat } from "@/lib/display-format";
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
  if (pathname === "/catalog" || pathname === CATALOG_ENTRY) return catalogMarkdown();
  if (pathname === "/agents") return [
    "# Connect an agent to Meridian", "",
    "Use Streamable HTTP POST at " + SITE_URL + "/mcp/public without credentials. Never send customer data or private workbooks.",
    "1. Find a design with architecture_search. Inspect its inputs and defaults with architecture_get.",
    "2. Confirm region, currency and sizing. Call plan_workload with section set to summary, then request design or plan for details.",
    "3. For standalone services, AVD, Fabric or AI, use engine_inputs and estimate_calculate. Check individual meters with rates_lookup.",
    "Report missing prices and readiness blockers. Validate the final estimate in Azure Pricing Calculator. Public tools cannot save or deploy.",
    "", mdLink("Setup and connection test", "/agents"), mdLink("Run a planning example", "/agents#examples"),
    mdLink("Visual Studio extension", "/agents#visual-studio"), mdLink("Architecture library", "/architectures"), "",
  ].join("\n");
  if (pathname === "/demo") return [
    "# Meridian interactive product demo", "",
    "Use your Azure Pricing Calculator Excel export as the primary source for a billing estimate. Check monthly and upfront totals, compare a new export and download a CSV in your browser. No sign-in is required. The separate retail example uses Microsoft list prices and sample assumptions.",
    "Trace an application request, size virtual machines, compare a reservation, estimate AI summaries and Fabric reporting, size virtual desktops, simulate a zone failure, estimate cost per resolution, preview rate changes, then export a dated estimate or share quantities for repricing.",
    "For a guided quote, choose a workload, select its regions, change quantities, compare charges and open the quote editor to save or share.",
    "", mdLink("Try the costing demo", "/demo#costing"), mdLink("Start the interactive demo", "/demo"), mdLink("Open the architecture library", "/architectures"),
    mdLink("Azure AI costs", "/ai"), ...costingLinks(), "",
  ].join("\n");
  if (pathname === "/ai") return aiMarkdown();
  if (pathname === "/fabric") return fabricMarkdown();
  if (pathname === "/avd") return avdMarkdown();
  if (pathname === "/engines") return enginesMarkdown();
  if (pathname === "/docs") return ["# Meridian documentation", "",
    ...DOCS.map(doc => mdLink(doc.label, "/docs/" + doc.slug) + " — " + doc.blurb), ""].join("\n");
  if (pathname === "/architectures") return ["# Azure reference architectures", "", budgetNote, "", ...costingLinks(), ...architectureLinks(), ""].join("\n");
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

const { date } = createDisplayFormat();
const snapshotLabel = (id: string) => `${date(snapshotDay(id))} snapshot`;
const pricingNote = "Interactive pages request current retail pricing and can reuse rates for up to six hours. Choose Refresh prices for a new lookup. Monthly totals use unrounded charges. The annual run rate assumes 12 identical months.";
const budgetNote = `Markdown covers ${costModels.reduce((sum, model) => sum + publicDesign(model).design.lines.length, 0)} cost lines across ${costModels.length} designs at Azure retail prices in USD. The 15 new designs, serverless API, landing zone and branch firewall use the ${snapshotLabel("serverless-api")}. Other designs use the ${snapshotLabel("private-app")}. ${pricingNote}`;
const modelNote = `Open one of ${costModels.length} Azure cost models without signing in. Choose an Azure region and adjust the quantities and review monthly, annual and upfront costs in USD. Meridian can reuse rates from Microsoft’s Azure Retail Prices API for up to six hours. Refresh prices for a new lookup.`;
const shareNote = "Sign in and choose Save quote to keep a private quote. Choose Share quote and confirm to create a read-only link. Anyone with the link can see later changes until you revoke it or it expires after 90 days. A public model URL opens the starting assumptions.";
const modelLink = (title: string, id: string) => mdLink(title, "/?model=" + encodeURIComponent(id) + "#cost-models");
const refreshNote = "Excel exports are snapshots. To update prices, export a new workbook from Azure Pricing Calculator with the correct agreement, then choose Upload new version in Calculator estimates. Review the changes before saving. Compare saved workbooks under Versions. Refresh Azure pricing is available for eligible Meridian quotes and structured JSON estimates only.";
const sources = [
  `- [Microsoft Azure Retail Prices API](${LEARN.retailApi.href})`,
  `- [Microsoft Azure Pricing Calculator](${LEARN.calculator.href})`,
  "- [Azure Well-Architected Framework](https://learn.microsoft.com/en-us/azure/well-architected/)",
  "- [Microsoft Cloud Adoption Framework for Azure](https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/)",
];

const architectureLinks = () => costModels.map(({ id, title }) => mdLink(title, "/architectures/" + id));

function reviewMarkdown(id: string) {
  const review = workloadReview(id);
  return [
    "### Security boundary", "", review.security, "",
    "### Storage", "", review.storage, "",
    "### High availability", "", review.ha, "",
    "### Disaster recovery", "", review.dr, "",
  ];
}

function expressRouteMarkdown() {
  return [
    "## ExpressRoute enterprise recovery design", "",
    "The retail estimate covers a single Azure region even when two circuits are selected. The following two-region example requires separate sizing. Simulating outages leaves the estimate unchanged.", "",
    "Connect each Standard circuit to both regional gateways in the same geopolitical area. Use two independent peering sites, two active links per site and four gateway connections. Each site advertises the corporate 10.10.0.0/16 prefix while reachable.", "",
    "| Region | Hub | App spoke | App load balancer | DNS inbound | Blob private endpoint |",
    "| --- | --- | --- | --- | --- | --- |",
    "| Primary | 10.20.0.0/16 | 10.21.0.0/16 | 10.21.1.10 | 10.20.2.4 | 10.20.1.4 |",
    "| Recovery | 10.30.0.0/16 | 10.31.0.0/16 | 10.31.1.10 | 10.30.2.4 | 10.30.1.4 |", "",
    "### Active-active links and preferred circuits", "",
    "Both links of each circuit are active. Equal-cost multipath (ECMP) assigns each flow to a path using the five-tuple of source and destination IP addresses, source and destination ports, and protocol. A TCP flow normally stays on one link per direction while paths are stable. Concurrent flows can use both links, with no guaranteed 50/50 split.", "",
    "For equal prefixes, this design prefers circuit 1 using higher customer BGP local preference toward Azure and higher gateway connection weight toward the corporate network. Keep both links equally preferred within each circuit. Verify both directions independently.", "",
    "### Capacity drill · 10 Gbps per circuit", "",
    "The retail quote uses 1 Gbps circuits and one ErGw2AZ gateway. In the enterprise simulator, compare 1 Gbps with ErGw2Az against 10 Gbps with ErGw3Az in each hub. This 10 Gbps example models 7 Gbps of WAN traffic toward the app after routing converges. The split is illustrative.", "",
    "| Event | Link 1A | Link 1B | Circuit 2 |",
    "| --- | --- | --- | --- |",
    "| Normal operation | 4 Gbps | 3 Gbps | Available |",
    "| Link 1A down | Down | 7 Gbps | Available |",
    "| Link 1B down | 7 Gbps | Down | Available |",
    "| Site 1 down | Down | Down | 7 Gbps across 2A and 2B |",
    "| Site 1 restored | Active | Active | Available |", "",
    "Allow the preferred routes to converge after restoration. Confirm that both links resume carrying flows. Size a single surviving link for the whole peak load and check gateway, router and carrier limits independently. Extra bandwidth from redundant links is not guaranteed. Test direct access to private endpoints separately because gateway throughput can be lower.", "",
    mdLink("Explore active-active link usage", "/architectures/expressroute#expressroute-ecmp"), "",
    "### Failure and recovery checks", "",
    "- **Link failure** · Confirm the surviving peer can carry peak demand.",
    "- **Site 1 failure** · Route through circuit 2 to the same primary account at 10.20.1.4. With only one circuit, the private path is unavailable.",
    "- **Both sites down** · Neither region is reachable from the corporate network over ExpressRoute. Restore a path before moving clients.",
    "- **Primary region failure** · Fence the old writer, recover app VMs with Azure Site Recovery and validate the secondary account at 10.30.1.4. Check the replicated block blobs against application checkpoints. Seed a separate writable container, obtain approval and test a write before switching private app DNS to 10.31.1.10.",
    "- **Failback** · Commit the validated VM failover and reprotect. Reconcile changed objects, test the restored path and resume primary writes only after fencing the secondary writer.", "",
    mdLink("Simulate ExpressRoute outages and recovery", "/architectures/expressroute#expressroute-connection"),
    "- [ExpressRoute high availability](https://learn.microsoft.com/en-us/azure/expressroute/designing-for-high-availability-with-expressroute)",
    "- [ExpressRoute traffic distribution and bandwidth](https://learn.microsoft.com/en-us/azure/expressroute/expressroute-faqs)",
    "- [ExpressRoute gateway performance](https://learn.microsoft.com/en-us/azure/expressroute/expressroute-about-virtual-network-gateways)",
    "- [ExpressRoute route selection](https://learn.microsoft.com/en-us/azure/expressroute/designing-for-disaster-recovery-with-expressroute-privatepeering)",
    "- [Azure VM disaster recovery](https://learn.microsoft.com/en-us/azure/site-recovery/azure-to-azure-architecture)",
    "- [Block blob object replication](https://learn.microsoft.com/en-us/azure/storage/blobs/object-replication-overview)",
    "- [Reprotection and failback](https://learn.microsoft.com/en-us/azure/site-recovery/azure-to-azure-how-to-reprotect)", "",
  ];
}

function serverlessMarkdown() {
  return [
    "## Serverless API traffic profiles", "",
    `The snapshot prices ${defaultApiProfile.name} in East US. Use the profile links for current Azure retail rates. Each call invokes one classic Consumption Function for an estimated 0.12 GB-s. Capacity runs for 730 hours. Each profile includes 5 GB of Hot LRS blob storage for the host. Add storage operations, any file share, consumers, checkpoints and extra retention separately.`, "",
    "| Profile | Calls/month | Events/call | Events/month | Event Hubs TU | Cosmos DB RU/s | Data GB | Logs GB |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...apiProfiles.map(({ id, name, values: [logs, calls, units, events, throughput, storage] }) =>
      `| [${name}](${SITE_URL}/?model=serverless-api&profile=${id}#cost-models) | ${calls}M | ${events} | ${calls * events}M | ${units} | ${throughput} | ${storage} | ${logs} |`), "",
    "Authenticate the caller at API Management, authorize the gateway identity at the Function and persist an operation ID before publishing events. Acknowledge acceptance after the broker confirms the send. Deduplicate retries and checkpoint only after the business change succeeds or the event is safely quarantined.", "",
    "Validate peak bytes and event counts, request units per operation and partition load. At ten times the High traffic average over 30 days, 2 KB events produce about 3.86 MB/s. This exceeds the two Standard throughput units included in that profile.", "",
    "API Management Consumption and classic Functions Consumption lack zone redundancy. Event Hubs Standard geo-disaster recovery copies metadata only. Budget a second region, a recoverable event source and a tested single-writer cutover before relying on regional recovery.", "",
    "Example drill targets include 99.9% of valid writes accepted within two seconds, a recovery point objective of 15 minutes and a recovery time objective of two hours. Measure these independently. The recovery objectives assume a funded standby.", "",
    mdLink("Walk through the request, event and recovery paths", "/architectures/serverless-api#serverless-guide"),
    "- [API Management reliability](https://learn.microsoft.com/en-us/azure/reliability/reliability-api-management)",
    "- [Azure Functions reliability](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions)",
    "- [Event Hubs quotas](https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-quotas)",
    "- [Event Hubs recovery](https://learn.microsoft.com/en-us/azure/reliability/reliability-event-hubs)", "",
  ];
}

const costingLinks = () => [mdLink("Microsoft Fabric architecture and costing", "/fabric"), mdLink("Fabric controls and audit paths", "/fabric#fabric-operations"), mdLink("Azure Virtual Desktop 3D costing", "/avd")];

function fabricMarkdown() {
  return [
    "# Microsoft Fabric architecture and costing", "",
    "Follow SQL and ADLS sources through Data Factory, OneLake, Spark, Warehouse, Direct Lake and Power BI. The pilot starts with F4 in Canada Central for 176 hours, 500 GB hot storage, two publishers and eight internal viewers. Choose an Azure region to check the available retail meters.", "",
    "Shared compute costs capacity units × active hours × the regional Compute Pool CU-hour rate. A reservation uses its full term price per CU divided by 12 or 36 months. Pausing does not remove a commitment. Separately metered Spark autoscale is additional.", "",
    "For each OneLake tier multiply average GB by its regular or BCDR rate. Cache is separate. Review qualifying paid licenses for publishers and viewers below F64. Check gateway, network and recovery costs. The quote separates user estimates from Azure retail rates.", "",
    mdLink("Open the Fabric calculator", "/fabric"), mdLink("Review security and recovery", "/fabric#fabric-guide"),
    "- [Microsoft Fabric pricing](https://azure.microsoft.com/en-us/pricing/details/microsoft-fabric/)", "",
  ].join("\n");
}
function avdMarkdown() {
  return [
    "# Azure Virtual Desktop costing", "",
    "The two-pool Canada Central example models 100 internal users and 100 external customers in CAD. Select a region to check Azure retail prices. The dated guide is specific to Canada Central. Values entered for operations, support, internal licensing, setup and contingency are assumptions.", "",
    "For each pool, round peak sessions divided by users per host up to the next whole host and add spares. Include out-of-hours baseline hosts, persistent disks and FSLogix profiles. Compare scheduled pay as you go with reserved hosts and a one-year savings plan.", "",
    "Check eligible internal licenses separately from external monthly active users. Separate RemoteApp-only customers from desktop users so each is counted once. Add the reserve and one-time costs separately.", "",
    "The architecture separates employee and commercial host pools, connects through the Microsoft-managed AVD gateway and isolates FSLogix profile access. The design includes Entra policy, audit queries, governance responsibilities and a three-zone capacity test. Baseline service allowances and shared extras are manual CAD estimates. Recovery storage and services need explicit sizing.", "",
    "In the hybrid example, Microsoft Entra Connect Sync exports scoped staff identities from on-premises AD DS to Microsoft Entra ID (Azure AD). Conditional Access evaluates sign-in. Application group assignments limit desktop access. Check external users separately and budget for sync infrastructure and licences.", "",
    mdLink("Hybrid identity and security", "/avd#avd-identity"), mdLink("Network and trust boundaries", "/avd#avd-architecture"), mdLink("Security", "/avd#avd-security"), mdLink("Audit queries", "/avd#avd-audit"), mdLink("Governance", "/avd#avd-governance"), mdLink("Recovery", "/avd#avd-recovery"), "",
    mdLink("Open the 3D costing engine", "/avd"), mdLink("Single-pool USD reference", "/architectures/avd"), "",
  ].join("\n");
}

function designMarkdown(id: string): string | null {
  const model = costModels.find(item => item.id === id);
  if (!model) return null;
  const {design:d} = publicDesign(model);
  const book = runbook(id);
  const update = updates[id];
  const monthly = d.lines.reduce((amount, line) => amount + line.monthly, 0);
  const cell = (text: string) => text.replaceAll("|", "\\|");
  return [
    "# " + d.title, "", model.purpose, "",
    "## " + update.title, "", update.change, "",
    ...update.paths.map(([from, protocol, to, boundary, rule, verify]) =>
      `- ${typeof from === "string" ? from : d.nodes[from][0]} → ${typeof to === "string" ? to : d.nodes[to][0]} · ${protocol}. ${boundary} · ${rule}. ${verify}`),
    "", update.validate, "", update.basis, "",
    `[${update.reference[0]}](${update.reference[1]})`,
    mdLink("Compare control costs", "/architectures/" + id + "#control-plan"), "",
    ...(id === "expressroute" ? expressRouteMarkdown() : []),
    "## Retail price snapshot", "", `This design uses the ${snapshotLabel(id)} of Azure retail prices in USD. ${pricingNote}`, "",
    "## Workload assumptions", "", model.assumptions[0], "",
    ...model.inputs.map(input => `- ${input.label} · ${input.initial.toLocaleString("en-US")}`), "",
    `Monthly USD ${monthly.toFixed(2)} · Annual USD ${(monthly * 12).toFixed(2)}`, "",
    "| Component | Cost item | Region | Sizing | WAF pillar | CAF focus | Monthly USD |",
    "| --- | --- | --- | --- | --- | --- | ---: |",
    ...d.lines.map(line => "| " + [line.component, "label" in line ? String(line.label) : line.role, line.region, line.basis, line.pillar, line.area, String(line.monthly)].map(cell).join(" | ") + " |"), "",
    "## Security, storage and recovery", "", ...reviewMarkdown(id),
    "## Security and data protection", "", book.data, "",
    ...book.security.map(([label,rule,test])=>"- **"+label+"** · "+rule+" "+test),"",
    "## Auditing", "", ...book.audit.map(([label,source,verify])=>"- **"+label+"** · "+source+" "+verify),"",
    mdLink("Log Analytics queries", "/architectures/"+id+"#audit"),"",
    "## Governance and ownership", "", ...book.governance.map(([label,action,proof])=>"- **"+label+"** · "+action+" "+proof),"",
    "## Availability exercise", "", ...book.availability, "",
    "## Recovery procedure", "", ...book.recovery.map((step,i)=>(i+1)+". "+step),"",book.extra,"",
    "## Compare a change", "", book.scenario.name, "", book.scenario.rationale, "",
    mdLink("Price this scenario and optional controls", "/architectures/"+id+"#scenario"),"",
    ...(id === "serverless-api" ? serverlessMarkdown() : []),
    "## Well-Architected Framework review", "", d.waf, "",
    "## Cloud Adoption Framework guidance", "", d.caf, "",
    "## Cost controls and exclusions", "", d.lever, "", ...new Set([model.assumptions[1], d.exclusions]), "",
    `- [Microsoft Learn guidance](${d.source})`,
    modelLink("Customize with Azure retail prices", id),
    mdLink("View this design", "/architectures/" + id), mdLink("All designs", "/architectures"), "",
  ].join("\n");
}

function catalogMarkdown() {
  return ["# " + CATALOG_TITLE, "", CATALOG_DESCRIPTION, "",
    "Search by service or VM size. Select the region and currency, then check the product, billing unit, pricing tier and date on the matching meter. Some Azure services use multiple meters.",
    "", mdLink("Open the interactive catalog", "/catalog"), mdLink("How Azure prices work", "/guide"), sources[0], ""].join("\n");
}

function aiMarkdown() {
  return ["# Azure OpenAI cost estimator", "",
    "Set the model, region, requests per day, days per month and tokens per request. Monthly requests equal daily requests multiplied by days. Price input, cached input, output and applicable embedding tokens separately. For a rate per million tokens, multiply tokens by the rate and divide by one million.",
    "", "Selecting a region sets the currency, which you can override. Enter an optional MACC discount only when it covers all token charges. It applies after caching and Batch savings.",
    "", "Signed-in users can choose Save quote on the AI costs page to keep the priced workload.",
    "", "Compare the same workload across available models. Review the assumptions for prompt caching and Batch usage. Provisioned throughput requires a separate estimate.",
    "", mdLink("Open the interactive estimator", "/ai"), mdLink("AI cost method", "/docs/ai-costs"), sources[0], ""].join("\n");
}

function enginesMarkdown() {
  return ["# Meridian cost calculations", "",
    "A calculator import records the exported estimate. A quote models Azure usage with retail rates, commitments and selected pricing assumptions.",
    "", refreshNote, "",
    "Forecasts apply growth and migration schedules to costs. Return on investment compares migration and current costs over time. Showback assigns charges to teams and business units.",
    "", ...costingLinks(), mdLink("Cost calculations", "/docs/cost-engines"), mdLink("Return on investment", "/docs/roi-engine"), mdLink("AI token costs", "/docs/ai-costs"), ""].join("\n");
}

export function llmsTxt(): string {
  return [
    "# Meridian — Azure Pricing Studio",
    "",
    "> Meridian is an independent Azure pricing and FinOps tool from AzureTools.wiki. It compares regional service rates, architecture costs and Azure Pricing Calculator estimates.",
    "",
    "## When to use Meridian (pricing.azuretools.wiki)",
    "",
    "Compare Azure VM sizes in 40+ regions, model reservations or savings plans, explore Azure OpenAI token costs and review an itemized design. Rate availability varies by service, term and region.",
    "",
    modelNote, "", budgetNote, "",
    "Microsoft’s Azure Retail Prices API supplies public list rates. Check the currency, region, SKU, pricing date and whether a price came from cache. Actual charges depend on usage, licensing, agreements, credits and taxes. The public rates exclude customer-specific discounts.",
    "",
    "## Agent access", "",
    "Streamable HTTP POST " + SITE_URL + "/mcp/public supports public costing, design and deployment planning. Use no credentials or customer data. Start with architecture_search and architecture_get, then plan_workload. Check exclusions and readiness before presenting a plan.",
    mdLink("Connect an MCP agent", "/agents"), mdLink("Run a planning example", "/agents#examples"),
    mdLink("Visual Studio extension", "/agents#visual-studio"), "",
    "## Public tools and explanations",
    "",
    mdLink("Home", "/"), ...costingLinks(),
    mdLink(`${costModels.length} interactive Azure cost models`, "/#cost-models"),
    mdLink("Pricing mandate", "/#pricing-mandate"),
    mdLink("Customize and share a quote", "/docs/cost-modeling#customize-and-share-a-cost-model"),
    mdLink("Azure Pricing by Service", "/catalog"),
    mdLink("VM comparison", "/compare/" + POPULAR_COMPARE_PAIRS[0]),
    mdLink("Interactive product demo", "/demo"),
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
    mdLink(`All ${costModels.length} designs`, "/architectures"),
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
    shareNote, "",
    "The separate AI costs page saves token quotes to Calculator estimates. Customer estimates and links containing private quote or invitation tokens are outside this public guide.",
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
  return [llmsTxt(), homeMarkdown(), guideMarkdown(), enginesMarkdown(), aiMarkdown(), fabricMarkdown(), avdMarkdown(), aboutMarkdown(),
    "# Architecture deployment checks", "", budgetNote, "",
    ...costModels.flatMap(({ id, title }) => [`## [${title}](${SITE_URL}/architectures/${id})`, "", ...reviewMarkdown(id)]),
    ...expressRouteMarkdown(), ...serverlessMarkdown()].join("\n");
}

function homeMarkdown(): string {
  return [
    "# Meridian — Azure Pricing Calculator & FinOps Studio", "",
    `Explore ${costModels.length} animated Azure designs, import a calculator workbook or compare services and regions. Each architecture maps components to costs, Azure Well-Architected Framework pillars and Cloud Adoption Framework guidance.`,
    "", budgetNote, "", refreshNote, "",
    "## Pricing mandate", "",
    "Price consistency and transparency over price purity. Use outcome pricing only when the provider controls every material step and both parties can define and verify success consistently. Otherwise, price measurable units such as input and output tokens, VM hours or GB of storage, and show the quantities, unit rates and assumptions.", "",
    mdLink("Read the pricing mandate", "/#pricing-mandate"), "",
    "## Customize an Azure cost model", "", modelNote, "", shareNote, "",
    ...costModels.map(model => modelLink(model.title, model.id)), "",
    "## Pricing questions", "",
    ...LANDING_FAQ.flatMap(item => ["### " + item.question, "", item.answer, ""]),
    "## Public tools", "",
    mdLink("Interactive cost models", "/#cost-models"),
    mdLink("Architecture library", "/architectures"), ...costingLinks(),
    mdLink("Azure Pricing by Service", "/catalog"),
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
    "## How Meridian works", "",
    mdLink("Explore the interactive diagram", "/about#how-it-works"),
    mdLink("Run a public workload example", "/agents#examples"), "",
    ...workflow.map((step, i) => `${i + 1}. **${step.title}.** ${step.detail}`),
    "", `[Build the customer costing sheet in Azure Pricing Calculator](${azureCalculator})`,
    mdLink("Upload the Excel export to Calculator estimates", "/estimates"),
    "", "## Example architectures", "",
    ...scenarios.map(example => mdLink(example.label, "/architectures/" + example.id) + " — " + example.notes.design[1] + " " + example.notes.calculator[1]),
    "", "Deployment planning is optional. Meridian does not provision resources.", "",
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
    "## How do I customize an Azure quote?", "", modelNote, "", shareNote, "",
    mdLink("Open the cost models", "/#cost-models"),
    mdLink("Customize and share a quote", "/docs/cost-modeling#customize-and-share-a-cost-model"), "",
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
