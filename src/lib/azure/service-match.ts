import { REGIONS } from "./regions";

export type CatalogServiceRef = { serviceFamily: string; serviceName: string };

const ALIASES: Record<string, string[]> = {
  "microsoft entra id": ["Microsoft Entra ID", "Azure Active Directory", "Microsoft Entra External ID"],
  "azure active directory": ["Azure Active Directory", "Microsoft Entra ID"],
  "azure monitor": ["Azure Monitor"],
  "key vault": ["Key Vault"],
  "application gateway": ["Application Gateway"],
  "azure firewall": ["Azure Firewall"],
  "azure bastion": ["Azure Bastion"],
  "azure dns": ["Azure DNS"],
  "azure ddos protection": ["Azure DDoS Protection"],
};

const OVERVIEWS: Record<string, { summary: string; docsUrl: string }> = {
  "application gateway": {
    summary: "Regional layer-7 load balancer. Retail meters cover gateway hours and capacity units, with WAF billed separately.",
    docsUrl: "https://azure.microsoft.com/pricing/details/application-gateway/",
  },
  "azure firewall": {
    summary: "Managed network firewall for Azure virtual networks. Retail meters cover deployment hours and data processed.",
    docsUrl: "https://azure.microsoft.com/pricing/details/azure-firewall/",
  },
  "azure monitor": {
    summary: "Logs, metrics, and alerts. Retail meters cover data ingestion, retention, and queried or alerted volume.",
    docsUrl: "https://azure.microsoft.com/pricing/details/monitor/",
  },
  "key vault": {
    summary: "Secrets, keys, and certificates. Retail meters cover operations and, for premium keys, key units.",
    docsUrl: "https://azure.microsoft.com/pricing/details/key-vault/",
  },
  "azure bastion": {
    summary: "Managed RDP and SSH access into virtual networks. Retail meters cover gateway hours and outbound data.",
    docsUrl: "https://azure.microsoft.com/pricing/details/azure-bastion/",
  },
  "azure dns": {
    summary: "Public and private DNS hosting. Retail meters cover hosted zones and DNS queries.",
    docsUrl: "https://azure.microsoft.com/pricing/details/dns/",
  },
  "microsoft entra id": {
    summary: "Cloud identity for users and apps. Free features stay free; premium licenses are billed per user.",
    docsUrl: "https://azure.microsoft.com/pricing/details/microsoft-entra-id/",
  },
  "azure active directory": {
    summary: "Cloud identity, now Microsoft Entra ID. Premium licenses are billed per user.",
    docsUrl: "https://azure.microsoft.com/pricing/details/microsoft-entra-id/",
  },
  "azure ddos protection": {
    summary: "Network-level DDoS protection for public IP resources. Retail meters cover the plan and protected resources.",
    docsUrl: "https://azure.microsoft.com/pricing/details/ddos-protection/",
  },
};

export function stripServiceDecorations(name: string): string {
  return name.replace(/\s*\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

export function serviceMatchKey(name: string): string {
  return stripServiceDecorations(name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function serviceCandidates(name: string): string[] {
  const original = name.trim();
  const stripped = stripServiceDecorations(original);
  const key = serviceMatchKey(stripped);
  const bare = stripped.replace(/^azure\s+/i, "").trim();
  const alias = ALIASES[key] ?? ALIASES[serviceMatchKey(bare)] ?? [];
  const values = [stripped, ...alias];
  if (bare && bare.toLowerCase() !== stripped.toLowerCase()) values.push(bare);
  if (original && serviceMatchKey(original) !== key) values.push(original);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const clean = value.trim();
    const id = clean.toLowerCase();
    if (!clean || seen.has(id)) continue;
    seen.add(id);
    result.push(clean);
  }
  return result;
}

export function matchCatalogService(requested: string, services: CatalogServiceRef[]): CatalogServiceRef | null {
  if (!requested.trim() || services.length === 0) return null;
  const keyed = services.map((service) => ({ service, key: serviceMatchKey(service.serviceName) }));
  for (const candidate of serviceCandidates(requested)) {
    const exact = keyed.find((item) => item.key === serviceMatchKey(candidate));
    if (exact) return exact.service;
  }
  const stripped = stripServiceDecorations(requested);
  const needles = [serviceMatchKey(stripped), serviceMatchKey(stripped.replace(/^azure\s+/i, ""))].filter((key) => key.length >= 4);
  const fuzzy = keyed.filter((item) => needles.some((needle) => item.key === needle || item.key.includes(needle) || needle.includes(item.key)));
  fuzzy.sort((left, right) => left.service.serviceName.length - right.service.serviceName.length);
  return fuzzy[0]?.service ?? null;
}

export function resolveRegionQuery(value: string | null | undefined): string | null {
  const raw = value?.trim() ?? "";
  if (!raw || raw === "—") return null;
  const key = raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const hit = REGIONS.find((region) => region.id === raw.toLowerCase() || region.name.toLowerCase() === raw.toLowerCase() || region.id === key || region.name.toLowerCase().replace(/[^a-z0-9]+/g, "") === key);
  return hit?.id ?? null;
}

export function catalogServiceHref(service: string, region?: string | null): string {
  const params = new URLSearchParams();
  params.set("service", service.trim());
  const regionId = resolveRegionQuery(region);
  if (regionId) params.set("region", regionId);
  return `/catalog?${params.toString()}`;
}

export function catalogLinkTarget(service: string | null, region: string | null, services: CatalogServiceRef[]) {
  const requested = service?.trim() ?? "";
  if (!requested) return null;
  const match = matchCatalogService(requested, services);
  const names = serviceCandidates(requested);
  return {
    serviceName: match?.serviceName ?? names[0] ?? requested,
    family: match?.serviceFamily ?? null,
    regionId: resolveRegionQuery(region),
    synced: Boolean(match),
    queries: match ? [match.serviceName] : names,
  };
}

export type ServiceRetirement = { status: "retired" | "retiring"; date: string; replacement: string };

/**
 * Services Microsoft has retired or scheduled for retirement. The Retail Prices API keeps
 * listing some of them, so the catalog flags them instead of offering their stale meters.
 */
const RETIREMENTS: Record<string, ServiceRetirement> = {
  "service fabric mesh": { status: "retired", date: "28 April 2021", replacement: "Azure Container Apps or Azure Kubernetes Service" },
  "azure blockchain": { status: "retired", date: "10 September 2021", replacement: "a partner ledger such as ConsenSys Quorum Blockchain Service" },
  "visual studio codespaces": { status: "retired", date: "17 February 2021", replacement: "GitHub Codespaces" },
  "storsimple": { status: "retired", date: "31 December 2022", replacement: "Azure File Sync or Azure Data Box" },
  "scheduler": { status: "retired", date: "31 January 2022", replacement: "Azure Logic Apps" },
  "time series insights": { status: "retired", date: "7 July 2024", replacement: "Azure Data Explorer or Microsoft Fabric Real-Time Intelligence" },
  "machine learning studio": { status: "retired", date: "31 August 2024", replacement: "Azure Machine Learning" },
  "azure database for mariadb": { status: "retired", date: "19 September 2025", replacement: "Azure Database for MySQL flexible server" },
  "azure remote rendering": { status: "retired", date: "30 September 2025", replacement: "a partner rendering service" },
  "azure spring cloud": { status: "retiring", date: "31 March 2028", replacement: "Azure Container Apps" },
};

export function serviceRetirement(name: string): ServiceRetirement | null {
  return RETIREMENTS[serviceMatchKey(stripServiceDecorations(name))] ?? null;
}

export function serviceOverview(name: string): { summary: string; docsUrl: string } {
  const known = OVERVIEWS[serviceMatchKey(name)];
  if (known) return known;
  const label = stripServiceDecorations(name) || "This service";
  return {
    summary: `${label} is priced from the Microsoft Retail Prices API. Choose a product and region to see live SKU meters.`,
    docsUrl: `https://azure.microsoft.com/pricing/?search=${encodeURIComponent(label)}`,
  };
}
