/** Illustrative design only. Opening this view never adds a resource or a price to the model. */
export const sampleNodes = [
  { id: "users", zone: "external" as const, name: "Browser users", kind: "users", region: "Internet", sku: "HTTPS · 443", price: "", x: -300, y: 200 },
  { id: "edge", zone: "edge" as const, name: "Application Gateway", kind: "network", region: "Canada Central", sku: "WAF_v2", price: "", x: 0, y: 200 },
  { id: "web", zone: "app" as const, name: "App Service", kind: "app", region: "Canada Central", sku: "P1v3 · Linux", price: "", x: 300, y: 200 },
  { id: "sql", zone: "data" as const, name: "Azure SQL Database", kind: "sql", region: "Canada Central", sku: "GP_Gen5_2", price: "", x: 600, y: 0 },
  { id: "blob", zone: "data" as const, name: "Blob Storage", kind: "blob", region: "Canada Central", sku: "Standard_LRS · Hot", price: "", x: 600, y: 400 },
  { id: "logs", zone: "ops" as const, name: "Log Analytics", kind: "monitor", region: "Canada Central", sku: "PerGB2018", price: "", x: 300, y: 500 },
];
export const sampleEdges = [
  { from: "users", to: "edge" },
  { from: "edge", to: "web" },
  { from: "web", to: "sql" },
  { from: "web", to: "blob" },
  { from: "web", to: "logs" },
];

export const origins = { browser: "Browser users", office: "On-premises client", partner: "Partner application" };
export type Origin = keyof typeof origins;

/** The non-billable source exists only in the diagram, never in a price request or a service count. */
export function withSource<T extends { id: string; x: number; y: number; origin?: Origin }>(nodes: T[], edges: typeof sampleEdges) {
  const entry = nodes.find((node) => node.origin);
  if (!entry?.origin) return { nodes, edges };
  const source = {
    ...sampleNodes[0], zone: "external" as const, name: origins[entry.origin],
    region: entry.origin === "browser" ? "Internet" : "External network", sku: "Traffic source",
    x: Math.min(...nodes.map((node) => node.x)) - 284, y: entry.y,
  };
  return { nodes: [source, ...nodes], edges: [{ from: source.id, to: entry.id }, ...edges] };
}
