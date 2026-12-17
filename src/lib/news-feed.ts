export type NewsKind = "update" | "costing" | "pricing";

export type NewsArticle = {
  id: string;
  title: string;
  url: string;
  summary: string;
  publishedAt: string | null;
  source: string;
  kind: NewsKind;
};

const FEEDS = [
  { url: "https://www.microsoft.com/releasecommunications/api/v2/azure/rss", source: "Azure service updates" },
  { url: "https://azure.microsoft.com/en-us/blog/feed/", source: "Azure Blog" },
] as const;

export const COSTING_LIBRARY: NewsArticle[] = [
  {
    id: "learn-cost-management",
    title: "Cost Management and billing",
    url: "https://learn.microsoft.com/en-us/azure/cost-management-billing/cost-management-billing-overview",
    summary: "Microsoft's overview of Azure Cost Management and billing: analyze costs, set budgets, and organize spending.",
    publishedAt: null,
    source: "Microsoft Learn",
    kind: "costing",
  },
  {
    id: "learn-waf-cost",
    title: "Azure Well-Architected Framework: Cost Optimization",
    url: "https://learn.microsoft.com/en-us/azure/well-architected/cost-optimization/",
    summary: "The cost optimization pillar: design guidance for efficient Azure workloads.",
    publishedAt: null,
    source: "Microsoft Learn",
    kind: "costing",
  },
  {
    id: "learn-finops",
    title: "FinOps Framework",
    url: "https://learn.microsoft.com/en-us/cloud-computing/finops/framework/finops-framework",
    summary: "The FinOps Framework on Microsoft Learn, for cloud financial operations.",
    publishedAt: null,
    source: "Microsoft Learn",
    kind: "costing",
  },
  {
    id: "learn-reservations",
    title: "Save costs with Azure reservations",
    url: "https://learn.microsoft.com/en-us/azure/cost-management-billing/reservations/save-compute-costs-reservations",
    summary: "How a one-year or three-year Azure reservation reduces the cost of eligible compute.",
    publishedAt: null,
    source: "Microsoft Learn",
    kind: "pricing",
  },
  {
    id: "learn-savings-plan",
    title: "Azure savings plan for compute",
    url: "https://learn.microsoft.com/en-us/azure/cost-management-billing/savings-plan/savings-plan-compute-overview",
    summary: "A one-year or three-year hourly spend commitment that can move across eligible compute.",
    publishedAt: null,
    source: "Microsoft Learn",
    kind: "pricing",
  },
  {
    id: "learn-hybrid-benefit",
    title: "Azure Hybrid Benefit",
    url: "https://learn.microsoft.com/en-us/azure/cost-management-billing/scope-level/overview-azure-hybrid-benefit-scope",
    summary: "Apply existing Windows Server and SQL Server licenses at a billing scope in Azure.",
    publishedAt: null,
    source: "Microsoft Learn",
    kind: "pricing",
  },
  {
    id: "learn-pricing-calculator",
    title: "Azure pricing calculator",
    url: "https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/pricing-calculator",
    summary: "Microsoft's guide to estimating Azure costs with the pricing calculator.",
    publishedAt: null,
    source: "Microsoft Learn",
    kind: "pricing",
  },
  {
    id: "azure-hybrid-benefit-pricing",
    title: "Azure Hybrid Benefit pricing",
    url: "https://azure.microsoft.com/en-us/pricing/hybrid-benefit/",
    summary: "Microsoft's pricing page for Azure Hybrid Benefit.",
    publishedAt: null,
    source: "Azure pricing",
    kind: "pricing",
  },
];

export function allowedArticleUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return host === "microsoft.com" || host.endsWith(".microsoft.com") || host.endsWith(".azure.com");
  } catch {
    return false;
  }
}

export function plainText(value: string): string {
  const withoutCdata = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  const withoutTags = withoutCdata.replace(/<[^>]+>/g, " ");
  const decoded = withoutTags
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
  return decoded.replace(/\s+/g, " ").trim();
}

export function parseRss(xml: string, source: string): NewsArticle[] {
  const articles: NewsArticle[] = [];
  const items = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) ?? [];
  for (const item of items) {
    const title = plainText(tag(item, "title"));
    const href = attrLink(item) || plainText(tag(item, "link"));
    if (!title || !allowedArticleUrl(href)) continue;
    const summary = clip(stripBoilerplate(plainText(tag(item, "description"))));
    const publishedAt = isoDate(tag(item, "pubDate") || tag(item, "a10:updated") || tag(item, "updated"));
    articles.push({
      id: href,
      title: clip(title, 180),
      url: href,
      summary,
      publishedAt,
      source,
      kind: "update",
    });
  }
  return articles;
}

export async function fetchOfficialUpdates(): Promise<NewsArticle[]> {
  const batches = await Promise.all(FEEDS.map(async (feed) => {
    try {
      const response = await fetch(feed.url, {
        headers: { accept: "application/rss+xml, application/xml, text/xml", "user-agent": "meridian-pricing-studio" },
        signal: AbortSignal.timeout(12_000),
        cache: "no-store",
      });
      if (!response.ok) return [];
      const xml = await response.text();
      if (!xml.includes("<item")) return [];
      return parseRss(xml, feed.source).slice(0, 12);
    } catch {
      return [];
    }
  }));
  const seen = new Set<string>();
  return batches
    .flat()
    .filter((article) => {
      if (seen.has(article.url)) return false;
      seen.add(article.url);
      return true;
    })
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

function tag(item: string, name: string): string {
  const match = item.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return match?.[1] ?? "";
}

function attrLink(item: string): string {
  const match = item.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  return match?.[1] ?? "";
}

function isoDate(value: string): string | null {
  const text = plainText(value);
  if (!text) return null;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function stripBoilerplate(value: string): string {
  return value
    .replace(/\s*The post .+ appeared first on Microsoft Azure Blog\s*\.?\s*$/i, "")
    .replace(/\.Learn more\b/g, ". Learn more")
    .trim();
}

function clip(value: string, max = 280): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}
