/** The only Azure data shared with the dashboard. No raw ARM payloads or credentials. */
export type DeploymentMetric = {
  label: string;
  unit: "count" | "percent";
  aggregation: "total" | "average";
  value: number | null;
  /** One bucket per completed UTC hour, oldest first. Missing samples remain null. */
  trend: (number | null)[];
};

export type DeploymentResource = {
  kind: "site" | "plan" | "postgres";
  label: string;
  name: string | null;
  region: string | null;
  sku: string | null;
  state: string | null;
  portalUrl: string | null;
  status: "ready" | "partial" | "unavailable" | "unconfigured";
  message: string | null;
  details: { label: string; value: string }[];
  metrics: DeploymentMetric[];
};

export type DeploymentSnapshot = {
  days: 1 | 7;
  fetchedAt: string;
  resources: DeploymentResource[];
};
