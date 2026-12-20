// Addresses, SKUs and controls describe the reference design. A price mapping never changes the customer's configuration.
export const hub = {
  site: {
    name: "On-premises datacenter", short: "On-premises", cidr: "192.168.0.0/16",
    zone: "Customer network", sku: "Branch VPN appliance",
    role: "A client opens the application at 10.1.1.4 over HTTPS. The site router sends this private traffic through the IPsec tunnel.",
    control: "Advertise only approved site prefixes. Keep the site and Azure address spaces distinct.",
    billing: "Site hardware, ISP and carrier charges are outside the Azure estimate.",
  },
  hub: {
    name: "Hub virtual network", short: "Hub VNet", cidr: "10.0.0.0/16",
    zone: "Shared connectivity", sku: "Two hub-to-spoke peerings",
    role: "The hub centralizes hybrid access and inspection. Each spoke peers with the hub. The spokes have no direct peering.",
    control: "Allow forwarded traffic on the peering links. Share the hub gateway with the application spoke using gateway transit.",
    billing: "VNet base cost is zero. Track peering data in both directions and both private DNS zones as shared costs.",
  },
  gatewaySubnet: {
    name: "GatewaySubnet", short: "GatewaySubnet", cidr: "10.0.0.0/27",
    zone: "VPN termination", sku: "Dedicated gateway subnet",
    role: "An explicit route for 10.1.0.0/16 sends site traffic to the firewall at 10.0.1.4 before it reaches the app.",
    control: "Keep gateway route propagation enabled. Avoid a default route to the firewall and leave this gateway subnet without an NSG.",
    billing: "The subnet has no separate base fee. Select VPN Gateway for its costs.",
  },
  vpn: {
    name: "Azure VPN Gateway", short: "VPN Gateway", cidr: "10.0.0.0/27",
    zone: "VPN termination", sku: "VpnGw1AZ · 1 site-to-site tunnel",
    role: "The route-based gateway terminates the IKEv2/IPsec tunnel and forwards the private request toward Azure Firewall.",
    control: "Use the application prefix route on GatewaySubnet. Verify effective return routes to the site through the gateway.",
    billing: "Include gateway hours, the public IP and applicable outbound data. Check site connection allowances.",
  },
  firewallSubnet: {
    name: "AzureFirewallSubnet", short: "AzureFirewallSubnet", cidr: "10.0.1.0/26",
    zone: "Inspection", sku: "Dedicated firewall subnet",
    role: "This subnet isolates Azure Firewall. The example uses its private address as the next hop for inspected traffic.",
    control: "Keep the route to the on-premises prefix via the VPN gateway. Use the actual assigned firewall address in all route tables.",
    billing: "The subnet has no separate base fee. Firewall and data processing charges are separate.",
  },
  firewall: {
    name: "Azure Firewall", short: "Azure Firewall", cidr: "10.0.1.4",
    zone: "Inspection", sku: "Standard · 730 hours",
    role: "The firewall inspects the incoming application connection and the separate connections from the VM to private data services.",
    control: "Allow site HTTPS to the app through a network rule. Use application rules for SQL Proxy and Blob HTTPS, with source NAT for symmetric replies. Standard does not decrypt TLS.",
    billing: "Include deployment hours, the public IP and processed GB. Enter each meter once.",
  },
  appVnet: {
    name: "Application virtual network", short: "App spoke", cidr: "10.1.0.0/16",
    zone: "Application spoke", sku: "Hub peering · remote gateway",
    role: "The workload spoke receives inspected traffic from the hub. The application starts a new connection to each data service.",
    control: "Use the remote hub gateway and explicit routes to the firewall. Link the SQL and Blob private DNS zones to this VNet and the hub.",
    billing: "VNet base cost is zero. Allocate the hub peering charges only once under shared connectivity.",
  },
  appSubnet: {
    name: "Application subnet", short: "App subnet", cidr: "10.1.1.0/24",
    zone: "Application spoke", sku: "NSG and custom route table",
    role: "Route 192.168.0.0/16, 10.2.1.4/32 and 10.2.1.5/32 to 10.0.1.4. This keeps the firewall on the return and data paths.",
    control: "Disable gateway route propagation on this workload route table. Limit incoming HTTPS to the approved site prefix.",
    billing: "No separate base fee for the subnet. Select the VM for compute and disk costs.",
  },
  vm: {
    name: "Application virtual machine", short: "App VM", cidr: "10.1.1.4",
    zone: "Application spoke", sku: "Standard_D4s_v5 · Linux · P10",
    role: "The VM terminates the HTTPS request. It opens separate SQL and Blob sessions using their normal service names resolved to private IPs.",
    control: "Use a private NIC and managed identity with least-privilege data access. No inbound public IP is required.",
    billing: "Model 730 VM hours plus the managed OS disk. Add any backup and monitoring charges to the estimate.",
  },
  dataVnet: {
    name: "Data virtual network", short: "Data spoke", cidr: "10.2.0.0/16",
    zone: "Private access spoke", sku: "Hub peering · Private Link",
    role: "The data spoke holds the network interfaces for two private endpoints. The database and storage account remain Azure platform services.",
    control: "Permit forwarded traffic from the hub. Verify DNS answers from both the workload and firewall before disabling public access.",
    billing: "VNet base cost is zero. Model the endpoint and Private Link charges separately.",
  },
  peSubnet: {
    name: "Private endpoint subnet", short: "Endpoint subnet", cidr: "10.2.1.0/24",
    zone: "Private access spoke", sku: "Two private endpoint NICs",
    role: "Separate addresses provide private connectivity to the SQL server and the Blob subresource.",
    control: "Enable private endpoint network policies for routes and security groups. Restrict access to the firewall source and required ports. Validate the effective routes.",
    billing: "No separate base fee for this subnet. Each endpoint has its own billable hours and traffic.",
  },
  sqlPe: {
    name: "SQL private endpoint", short: "SQL endpoint", cidr: "10.2.1.4",
    zone: "Private access spoke", sku: "Private Link · sqlServer",
    role: "The app resolves the SQL server name through privatelink.database.windows.net. The firewall proxies the SQL connection to this address.",
    control: "Approve the endpoint connection and use TCP 1433 in SQL Proxy mode. Redirect mode would require a different network design.",
    billing: "Map a single SQL endpoint plus its inbound and outbound data charges.",
  },
  blobPe: {
    name: "Blob private endpoint", short: "Blob endpoint", cidr: "10.2.1.5",
    zone: "Private access spoke", sku: "Private Link · blob",
    role: "The Blob service name resolves privately through privatelink.blob.core.windows.net. HTTPS reaches this endpoint via the firewall.",
    control: "Approve the Blob subresource connection. Other subresources, such as Files or DFS, may need additional endpoints.",
    billing: "Map a single Blob endpoint plus its inbound and outbound data charges.",
  },
  sql: {
    name: "Azure SQL Database", short: "SQL Database", cidr: "Private Link",
    zone: "Azure platform service", sku: "General Purpose · 2 vCores",
    role: "The database accepts the app’s private connection through the SQL server endpoint. The database itself sits outside the spoke.",
    control: "Use Microsoft Entra authentication and grant only required database permissions. Disable public access after verifying Private Link.",
    billing: "Include database compute, storage, licensing and any additional backup retention.",
  },
  blob: {
    name: "Azure Blob Storage", short: "Blob Storage", cidr: "Private Link",
    zone: "Azure platform service", sku: "StorageV2 · Hot LRS · 1 TB",
    role: "The storage account receives requests for objects through its Blob private endpoint. Responses follow the same session.",
    control: "Limit data roles to the required container. Confirm private DNS and block public network access after validation.",
    billing: "Include stored capacity, read and write operations and applicable transfer charges.",
  },
};

export type HubId = keyof typeof hub;
export const hubIds = Object.keys(hub) as HubId[];

export const paths: { name: string; protocol: string; nodes: HubId[]; note: string; reply: string }[] = [
  {
    name: "Site to app", protocol: "IPsec · HTTPS 443", nodes: ["site", "vpn", "firewall", "vm"],
    note: "The gateway decrypts the tunnel. Azure Firewall allows the approved site prefix to reach the private VM over HTTPS.",
    reply: "The app subnet routes the site prefix back through the firewall. The VPN gateway encrypts the reply for the site.",
  },
  {
    name: "App to SQL", protocol: "MSSQL · TCP 1433", nodes: ["vm", "firewall", "sqlPe", "sql"],
    note: "A new SQL session uses the server name and Proxy mode. The application rule routes the request through the SQL private endpoint.",
    reply: "SQL returns on the established connection. Source NAT on the firewall application rule keeps the reply on the inspected path.",
  },
  {
    name: "App to Blob", protocol: "HTTPS · TCP 443", nodes: ["vm", "firewall", "blobPe", "blob"],
    note: "A separate HTTPS connection uses the storage account name and the private IP for the Blob subresource.",
    reply: "The Blob response returns through the private endpoint and the stateful firewall to the application VM.",
  },
];

// Round, fictional planning allowances. Never merge them with a real pricing source.
export type HubCostLine = { id: string; name: string; detail: string; monthly: number | null; target?: HubId };
type Allowance = HubCostLine & { target: HubId; icon?: "ip" | "disk" | "peering" | "dns" };
export const exampleCosts: Allowance[] = [
  { id: "gateway", name: "VPN Gateway", detail: "VpnGw1AZ · 730 hours", target: "vpn", monthly: 200 },
  { id: "out", name: "VPN outbound data", detail: "Site-to-site transfer", target: "vpn", monthly: 15 },
  { id: "vpn-ip", name: "Gateway public IP", detail: "Standard IPv4", target: "vpn", monthly: 5, icon: "ip" },
  { id: "deployment", name: "Azure Firewall", detail: "Standard · 730 hours", target: "firewall", monthly: 1200 },
  { id: "processing", name: "Data processing", detail: "Firewall traffic", target: "firewall", monthly: 30 },
  { id: "fw-ip", name: "Firewall public IP", detail: "Standard IPv4", target: "firewall", monthly: 5, icon: "ip" },
  { id: "peering", name: "VNet peering", detail: "App and hub traffic · both ends", target: "hub", monthly: 20, icon: "peering" },
  { id: "dns", name: "Private DNS", detail: "Two zones and queries", target: "hub", monthly: 2, icon: "dns" },
  { id: "compute", name: "Virtual machine", detail: "D4s v5 · Linux · 730 hours", target: "vm", monthly: 205 },
  { id: "disk", name: "Managed OS disk", detail: "P10 · 128 GiB", target: "vm", monthly: 25, icon: "disk" },
  { id: "endpoint-1", name: "SQL private endpoint", detail: "Endpoint hours and data processing", target: "sqlPe", monthly: 12 },
  { id: "endpoint-2", name: "Blob private endpoint", detail: "Endpoint hours and data processing", target: "blobPe", monthly: 14 },
  { id: "db", name: "Azure SQL Database", detail: "General Purpose · compute and storage", target: "sql", monthly: 510 },
  { id: "objects", name: "Azure Blob Storage", detail: "Hot LRS · capacity and transactions", target: "blob", monthly: 32 },
];

export const chargeTargets: HubId[] = ["vpn", "firewall", "hub", "vm", "sqlPe", "blobPe", "sql", "blob"];

export function hubCharges(lines: HubCostLine[]) {
  const groups = new Map<HubId, HubCostLine[]>();
  const unmatched: HubCostLine[] = [];
  for (const line of lines) {
    if (!line.target || !chargeTargets.includes(line.target)) {
      unmatched.push(line);
      continue;
    }
    const items = groups.get(line.target) ?? [];
    items.push(line);
    groups.set(line.target, items);
  }
  const costs = new Map<HubId, number | null>();
  let subtotal = 0;
  for (const id of hubIds) {
    const items = groups.get(id) ?? [];
    if (id === "site" || (chargeTargets.includes(id) && !items.length) ||
        items.some((item) => item.monthly == null || !Number.isFinite(item.monthly) || item.monthly < 0)) {
      costs.set(id, null);
      continue;
    }
    const amount = items.reduce((sum, item) => sum + item.monthly!, 0);
    costs.set(id, amount);
    subtotal += amount;
  }
  const missing = chargeTargets.filter((id) => costs.get(id) == null);
  return { costs, subtotal, missing, unmatched, groups };
}

export function targetName(id: HubId) {
  return id === "hub" ? "Hub peering and Private DNS" : hub[id].name;
}

export function hubSettings(id: HubId) {
  const node = hub[id];
  return [
    { label: "Reference architecture", value: "Hub and spoke · " + targetName(id) },
    { label: "Reference trust boundary", value: node.zone },
    { label: "Reference address or access", value: node.cidr },
  ];
}
