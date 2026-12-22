import type { Metadata } from "next";
import { costModels } from "@/lib/cost-models/catalog";
import { DOCS } from "@/lib/docs-index";
import { DATE_MODIFIED, DATE_PUBLISHED, SOFTWARE_VERSION } from "@/lib/release";

export const SITE_URL = "https://pricing.azuretools.wiki";
export const SITE_NAME = "Meridian — Azure Pricing Calculator & FinOps Studio";
export const SUPPORT_EMAIL = "support@azuretools.wiki";

export const POPULAR_VM_SKUS = [
  "Standard_D2s_v5",
  "Standard_D4s_v5",
  "Standard_D8s_v5",
  "Standard_D4ds_v5",
  "Standard_E4s_v5",
  "Standard_E8s_v5",
  "Standard_E4-2s_v5",
  "Standard_B1s",
  "Standard_B1ls",
  "Standard_B2s",
  "Standard_B2ms",
  "Standard_B4ms",
  "Standard_B8ms",
  "Standard_B2s_v2",
  "Standard_B2as_v2",
  "Standard_B2ps_v2",
  "Standard_A2_v2",
  "Standard_F4s_v2",
  "Standard_NC4as_T4_v3",
] as const;

export const POPULAR_COMPARE_PAIRS = [
  "Standard_D4s_v5-vs-Standard_D8s_v5",
  "Standard_D4s_v5-vs-Standard_E4s_v5",
  "Standard_D2s_v5-vs-Standard_B2s",
  "Standard_B2s_v2-vs-Standard_D2s_v5",
  "Standard_E4-2s_v5-vs-Standard_E4s_v5",
  "Standard_B1s-vs-Standard_B2s",
] as const;

export function pageMeta(input: { path: string; title: string; description: string }): Metadata {
  const url = SITE_URL + input.path;
  const images = [{ url: SITE_URL + "/opengraph-image", width: 1200, height: 630, alt: SITE_NAME }];
  const privatePage = isPrivatePath(input.path);
  return {
    title: input.title,
    description: input.description,
    ...(privatePage ? { robots: { index: false, follow: false } } : {}),
    alternates: {
      canonical: url,
      // All other public articles negotiate their own Markdown on the same path.
      ...(!privatePage ? { types: { "text/markdown": input.path === "/" ? SITE_URL + "/index.md" : url } } : {}),
    },
    openGraph: {
      type: "website",
      url,
      title: input.title,
      description: input.description,
      siteName: "Meridian",
      images,
    },
    twitter: { card: "summary_large_image", title: input.title, description: input.description, images },
  };
}

export function organizationNode() {
  return {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: "AzureTools.wiki",
    url: SITE_URL,
    description: "AzureTools.wiki publishes Meridian, an independent studio for Azure retail pricing, VM comparisons, and FinOps estimates.",
    sameAs: ["https://azuretools.wiki"],
    email: SUPPORT_EMAIL,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: SUPPORT_EMAIL,
      areaServed: "CA",
      availableLanguage: ["English"],
    },
    address: {
      "@type": "PostalAddress",
      addressLocality: "Toronto",
      addressRegion: "ON",
      addressCountry: "CA",
    },
  };
}

export function websiteNode() {
  return {
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: "Meridian",
    url: SITE_URL,
    publisher: { "@id": `${SITE_URL}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_URL}/catalog?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function softwareNode() {
  return {
    "@type": "SoftwareApplication",
    "@id": `${SITE_URL}/#app`,
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: SITE_URL,
    description: "Customize Azure workloads with retail prices, save itemized quotes and share costs with a read-only link.",
    featureList: [
      "Customizable Azure cost models with live retail pricing",
      "Regional Azure VM and service pricing",
      "Animated Azure architectures with itemized costs",
      "Azure OpenAI token cost modeling",
      "Azure Pricing Calculator imports and version comparisons",
      "Before and after pricing review",
      "Private quotes and read-only sharing",
    ],
    image: SITE_URL + "/opengraph-image",
    inLanguage: "en",
    isPartOf: { "@id": SITE_URL + "/#website" },
    softwareVersion: SOFTWARE_VERSION,
    datePublished: DATE_PUBLISHED,
    dateModified: DATE_MODIFIED,
    provider: { "@id": `${SITE_URL}/#organization` },
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      description: "A free Meridian account includes pricing tools. Azure resources are billed separately.",
    },
  };
}

export function siteGraph() {
  return {
    "@context": "https://schema.org",
    "@graph": [organizationNode(), websiteNode(), softwareNode()],
  };
}

export function faqGraph(items: readonly { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

export const ABOUT_FAQS = [
  {
    question: "Is Meridian an official Microsoft product?",
    answer: "No. Meridian is an independent FinOps workspace from AzureTools.wiki. It prices designs with Microsoft's public Azure Retail Prices API.",
  },
  {
    question: "Which Azure VM sizes can Meridian price?",
    answer: "Any armSkuName Microsoft publishes, including burstable B-series, Bsv2, Basv2, Bpsv2, Av2, and constrained sizes such as Standard_E4-2s_v5. The directory in search is a map, not a limit. The live Retail Prices lookup uses the exact size name.",
  },
  {
    question: "Where do Meridian's prices come from?",
    answer: "Live queries to https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview. Consumption, reservation, savings plan, Spot, and low-priority meters are classified from that response.",
  },
  {
    question: "How long does a shared quote link last?",
    answer: "A read-only share link expires 90 days after it is created. The owner can revoke it sooner.",
  },
];

export const GUIDE_FAQS = [
  {
    question: "How does Meridian turn a reservation into a monthly number?",
    answer: "Microsoft publishes the full 1-year or 3-year commitment. Meridian divides a 1-year commitment by 12 and a 3-year commitment by 36 for a monthly view, and by 8,760 or 26,280 for an hourly view.",
  },
  {
    question: "Do Azure Hybrid Benefit and Dev/Test stack?",
    answer: "They do not stack. Each one removes a Windows or SQL license once. Meridian applies that removal a single time.",
  },
  {
    question: "How many hours are in a Meridian month?",
    answer: "The default is 730 hours, which is 24 times 365 divided by 12. An estimate can use a shorter duty cycle, such as 160 hours.",
  },
];

// A single policy for search engines, Markdown negotiation and response headers.
// This is discovery policy only. Route authorization still runs on the server.
export const PRIVATE_PREFIXES = [
  "/assistant", "/reviews", "/mcp", "/studio", "/calculator", "/sheets", "/s/", "/estimates", "/settings", "/teams", "/admin", "/azure-resources",
  "/activity", "/audit", "/capacity", "/customers", "/feedback", "/organization", "/overview",
  "/shared/", "/join/", "/login", "/reset-password", "/welcome", "/api/",
];

export function isPrivatePath(path: string) {
  return PRIVATE_PREFIXES.some(prefix => prefix.endsWith("/")
    ? path.startsWith(prefix) : path === prefix || path.startsWith(prefix + "/"));
}

export function sitemapEntries(): { url: string; lastModified?: string }[] {
  // Omit unknown modification dates. Regenerating the sitemap is not a page edit.
  const updated = ["/", "/fabric", "/avd", "/guide", "/engines", "/catalog", "/architectures", "/contact", "/docs", "/docs/cost-modeling", "/docs/api", "/docs/api-routes",
    ...costModels.map(({ id }) => "/architectures/" + id)];
  const other = [
    "/about", "/privacy", "/ai", "/demo", "/agents",
    ...DOCS.map(({ slug }) => "/docs/" + slug).filter(path => !updated.includes(path)),
    ...POPULAR_VM_SKUS.map(sku => "/vm/" + encodeURIComponent(sku)),
    ...POPULAR_COMPARE_PAIRS.map(pair => "/compare/" + encodeURIComponent(pair)),
  ];
  return [
    ...updated.map(path => ({ url: SITE_URL + path, lastModified: DATE_MODIFIED })),
    ...other.map(path => ({ url: SITE_URL + path })),
  ];
}
