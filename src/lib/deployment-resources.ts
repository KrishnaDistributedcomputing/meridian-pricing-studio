import "server-only";

import type { DeploymentMetric, DeploymentResource, DeploymentSnapshot } from "./deployment-types";

const ARM = "https://management.azure.com";
const HOUR = 3_600_000;
type Spec = {
  kind: DeploymentResource["kind"];
  label: string;
  setting: string;
  type: string;
  api: string;
  aggregation: DeploymentMetric["aggregation"];
  meters: [name: string, label: string, unit: DeploymentMetric["unit"]][];
};

// Scope comes entirely from the deployment. No subscription enumeration or client-supplied resource paths.
const SPECS: Spec[] = [
  {
    kind: "site", label: "App Service", setting: "MERIDIAN_AZURE_SITE_ID",
    type: "Microsoft.Web/sites", api: "2024-11-01", aggregation: "total",
    meters: [["Requests", "Requests", "count"], ["Http5xx", "HTTP 5xx", "count"]],
  },
  {
    kind: "plan", label: "App Service plan", setting: "MERIDIAN_AZURE_PLAN_ID",
    type: "Microsoft.Web/serverfarms", api: "2024-11-01", aggregation: "average",
    meters: [["CpuPercentage", "CPU", "percent"], ["MemoryPercentage", "Memory", "percent"]],
  },
  {
    kind: "postgres", label: "PostgreSQL Flexible Server", setting: "MERIDIAN_AZURE_POSTGRES_ID",
    type: "Microsoft.DBforPostgreSQL/flexibleServers", api: "2024-08-01", aggregation: "average",
    meters: [
      ["cpu_percent", "CPU", "percent"], ["memory_percent", "Memory", "percent"],
      ["storage_percent", "Storage used", "percent"], ["active_connections", "Active connections", "count"],
    ],
  },
];

function resourceId(spec: Spec): string | null {
  const id = process.env[spec.setting]?.trim() ?? "";
  const parts = id.match(/^\/subscriptions\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\/resourceGroups\/([\p{L}\p{N}_.()-]{1,90})\/providers\/([a-z.]+\/[a-z]+)\/([a-z0-9_-][a-z0-9_.-]*)$/iu);
  if (!parts || parts[1].endsWith(".") || parts[2].toLowerCase() !== spec.type.toLowerCase()) return null;
  return id;
}

async function readJson(url: URL, headers: Record<string, string>, timeout: number) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeout), cache: "no-store", redirect: "error" });
  if (!res.ok) return null;
  return res.json();
}

/** App Service's system-assigned identity. The local header is never sent to ARM or any redirect. */
async function getToken(): Promise<string | null> {
  const endpoint = process.env.IDENTITY_ENDPOINT;
  const secret = process.env.IDENTITY_HEADER;
  if (!endpoint || !secret) return null;
  const url = new URL(endpoint);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  // The App Service token endpoint is local. Never forward its header to an external origin.
  const local = /^(?:127\.\d+|169\.254|10\.\d+|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d+\.\d+$/;
  if (!local.test(url.hostname) && url.hostname !== "localhost" && url.hostname !== "[::1]") return null;
  url.searchParams.set("api-version", "2019-08-01");
  url.searchParams.set("resource", ARM + "/");
  const token = await readJson(url, { "X-IDENTITY-HEADER": secret }, 3000);
  return typeof token?.access_token === "string" ? token.access_token : null;
}

type Metadata = {
  location?: string;
  sku?: { name?: string; tier?: string; capacity?: number };
  properties?: {
    state?: string; status?: string; provisioningState?: string; httpsOnly?: boolean;
    siteConfig?: { linuxFxVersion?: string }; numberOfSites?: number; version?: string;
    storage?: { storageSizeGB?: number }; backup?: { backupRetentionDays?: number };
    highAvailability?: { mode?: string };
  };
};

function describe(kind: DeploymentResource["kind"], meta: Metadata) {
  const props = meta.properties ?? {};
  const details: DeploymentResource["details"] = [];
  function add(label: string, value?: string | number, suffix = "") {
    if ((typeof value === "string" && value) || typeof value === "number") details.push({ label, value: String(value) + suffix });
  }
  if (kind === "site") {
    add("Runtime", props.siteConfig?.linuxFxVersion);
    if (typeof props.httpsOnly === "boolean") add("HTTPS only", props.httpsOnly ? "Yes" : "No");
  } else if (kind === "plan") {
    add("Instances", meta.sku?.capacity);
    add("Apps on plan", props.numberOfSites);
  } else {
    add("PostgreSQL version", props.version);
    add("Allocated storage", props.storage?.storageSizeGB, " GiB");
    add("Backup retention", props.backup?.backupRetentionDays, " days");
    add("High availability", props.highAvailability?.mode);
  }
  return {
    region: meta.location ?? null,
    state: props.state ?? props.status ?? props.provisioningState ?? null,
    sku: [meta.sku?.name, meta.sku?.tier].filter(Boolean).join(" · ") || null,
    details,
  };
}

type Series = {
  name?: { value?: string };
  timeseries?: { data?: { timeStamp: string; average?: number; total?: number }[] }[];
};

function summarize(spec: Spec, series: Series[], start: number, hours: number): DeploymentMetric[] {
  return spec.meters.map(([name, label, unit]) => {
    const row = series.find((s) => typeof s?.name?.value === "string" && s.name.value.toLowerCase() === name.toLowerCase());
    const trend = Array<number | null>(hours).fill(null);
    // No dimension filter is sent. Azure Monitor aggregates across the entire resource.
    const points = row?.timeseries?.[0]?.data;
    for (const point of Array.isArray(points) ? points : []) {
      if (typeof point?.timeStamp !== "string") continue;
      const index = Math.floor((Date.parse(point.timeStamp) - start) / HOUR);
      const value = point[spec.aggregation];
      if (index >= 0 && index < hours && typeof value === "number" && Number.isFinite(value)) trend[index] = value;
    }
    const samples = trend.filter((n): n is number => n != null);
    const sum = samples.reduce((a, b) => a + b, 0);
    const value = !samples.length ? null : spec.aggregation === "total" ? sum : sum / samples.length;
    return { label, unit, aggregation: spec.aggregation, value, trend };
  });
}

async function readResource(spec: Spec, id: string | null, token: string | null, start: number, end: number): Promise<DeploymentResource> {
  const base: DeploymentResource = {
    kind: spec.kind, label: spec.label, name: id?.split("/").at(-1) ?? null,
    region: null, sku: null, state: null, details: [], metrics: [],
    portalUrl: id ? "https://portal.azure.com/#resource" + id + "/overview" : null,
    status: "unconfigured", message: null,
  };
  if (!id) return { ...base, message: "Set " + spec.setting + " to the full Azure resource ID." };
  if (!token) return { ...base, status: "unavailable", message: "Check the App Service managed identity." };

  const resource = new URL(ARM + id);
  resource.searchParams.set("api-version", spec.api);
  const monitor = new URL(ARM + id + "/providers/Microsoft.Insights/metrics");
  monitor.search = new URLSearchParams({
    "api-version": "2023-10-01", interval: "PT1H", aggregation: spec.aggregation,
    timespan: new Date(start).toISOString() + "/" + new Date(end).toISOString(),
    metricnames: spec.meters.map(([name]) => name).join(","),
  }).toString();
  const headers = { Authorization: "Bearer " + token };
  const [meta, data] = await Promise.all([resource, monitor].map((url) => readJson(url, headers, 6000).catch(() => null)));
  const series = Array.isArray(data?.value) ? data.value : null;
  const metrics = summarize(spec, series ?? [], start, (end - start) / HOUR);
  const details = meta?.properties ? describe(spec.kind, meta) : null;
  const hasUsage = metrics.some((m) => m.value != null);
  const complete = metrics.every((m) => m.trend.every((point) => point != null));
  const status = details && complete ? "ready" : details || hasUsage ? "partial" : "unavailable";
  let message = null;
  if (!details && !hasUsage) message = "Check the resource ID and Monitoring Reader access.";
  else if (!details) message = "Usage is available, but resource details could not be read.";
  else if (!series) message = "Azure Monitor did not respond successfully. Check metric access.";
  else if (!hasUsage) message = "Azure Monitor reported no samples for this period.";
  else if (!complete) message = "Some hourly samples are missing. Figures include only reported hours.";
  return { ...base, ...details, metrics, status, message };
}

// The dashboard is deployment-wide. Coalesce concurrent requests per period, caching only sanitized results.
const cache = new Map<DeploymentSnapshot["days"], { key: string; expires: number; value: Promise<DeploymentSnapshot> }>();

export async function getDeploymentResources(days: 1 | 7): Promise<DeploymentSnapshot> {
  const ids = SPECS.map(resourceId);
  const now = Date.now();
  const end = Math.floor(now / HOUR) * HOUR;
  const key = ids.join("|") + "|" + end;
  const cached = cache.get(days);
  if (cached && cached.key === key && now < cached.expires) return cached.value;

  const value = (async () => {
    const token = ids.some(Boolean) ? await getToken().catch(() => null) : null;
    const resources = await Promise.all(SPECS.map((spec, index) => readResource(spec, ids[index], token, end - days * 24 * HOUR, end)));
    return { days, fetchedAt: new Date(now).toISOString(), resources };
  })();
  cache.set(days, { key, expires: now + 5 * 60_000, value });
  return value;
}
