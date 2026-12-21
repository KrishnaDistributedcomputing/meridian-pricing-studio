// Original sheet tags and companion workbooks encoded the high-traffic
// quantities in the role. Match exactly, only within this architecture.
export const legacyServerlessRoles: ReadonlyMap<string, string> = new Map([
  ["API Management Consumption (50M calls)", "API Management Consumption"],
  ["Functions execution time (6M GB-s)", "Functions execution time"],
  ["Functions executions (50M)", "Functions executions"],
  ["Event Hubs Standard (2 throughput units)", "Event Hubs Standard throughput"],
  ["Event Hubs ingress (500M events)", "Event Hubs ingress"],
  ["Operational data, Cosmos DB 2000 RU/s", "Cosmos DB throughput"],
  ["Operational data, Cosmos DB storage 100 GB", "Cosmos DB storage"],
  ["Log Analytics ingestion (50 GB)", "Log Analytics ingestion"],
]);

export function currentRole(id: string | undefined, role: string): string {
  // Preserve assignments in estimates created before gateway SKU consolidation.
  if ((id === "landing-zone" || id === "branch-firewall") && role === "VPN Gateway VpnGw2") return "VPN Gateway VpnGw2AZ";
  return id === "serverless-api" ? legacyServerlessRoles.get(role) ?? role : role;
}
