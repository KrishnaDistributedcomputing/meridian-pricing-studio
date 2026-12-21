import type { WorkDraft } from "../../azure/resolve";
import type { Workload } from "./types";

// Keep per-GB usage separate from the number of hourly resources. These
// Retail Prices API meters are global only where Microsoft publishes them so.
function meter(region: string, role: string, serviceName: string, productName: string, skuEquals: string,
  meterName: string, quantity = 1, usage = 1, serviceFamily = "Networking"): WorkDraft {
  return {
    kind: "meter", region, role, group: serviceFamily, serviceFamily, serviceName, productName, skuEquals, meterName,
    quantity, usage, hoursPerMonth: 730, ...(region === "Global" && { lockRegion: true }),
  };
}

const publicIps = (region: string, quantity: number) => meter(region, "Static public IPv4", "Virtual Network",
  "IP Addresses", "Standard", "Standard IPv4 Static Public IP", quantity);
const logs = (region: string, gb: number) => meter(region, "Log Analytics ingestion", "Log Analytics", "Log Analytics",
  "Analytics Logs", "Analytics Logs Data Ingestion", 1, gb, "Management and Governance");
const linux = (region: string, quantity: number): WorkDraft => ({
  kind: "vm", role: "Linux D2s v5 with P10", group: "Compute", region, sku: "Standard_D2s_v5", quantity,
  os: "linux", model: "payg", riBilling: "monthly", hoursPerMonth: 730,
  disks: [{ series: "premium", size: "P10", redundancy: "LRS", count: quantity }],
});
const logInput = { label: "Diagnostic ingestion (GB)", min: 10, initial: 20, step: 10, max: 5000 };

const vpn: Workload = {
  id: "site-vpn", region: "eastus", category: "infrastructure",
  design: {
    title: "Site-to-site VPN with gateway transit",
    purpose: "Connect an office to a private app across a shared VPN hub. Follow four IPsec tunnels, BGP routes and a spoke load balancer.",
    owner: "Hybrid connectivity", environment: "production",
    source: "https://learn.microsoft.com/en-us/azure/vpn-gateway/about-active-active-gateways",
    waf: "Withdraw one branch route during a file transfer. Measure BGP convergence and application retries separately from tunnel uptime.",
    caf: "Allocate the shared gateway to network operations and reconcile peering bytes against the spoke owner's application data.",
    lever: "Check peak encrypted throughput and tunnel counts before changing the gateway SKU. Peering meters charge both ends of a crossing.",
    exclusions: "Add customer routers, ISP links, applicable outbound VPN bandwidth, app data services, backup and a separate recovery hub. The design assumes no central inspection appliance.",
    nodes: [
      ["VPN Gateway", "network", -1, ["Active-active VpnGw2AZ", "Static public IPv4"], [394.2, 7.3], "RE", "Ready"],
      ["Hub peering", "network", 0, ["Peering egress", "Peering ingress"], [10, 10], "CO", "Plan"],
      ["Internal load balancer", "network", 1, ["Internal balancing rules", "Load-balanced data"], [18.25, 5], "RE", "Ready"],
      ["Spoke app VMs", "vm", 2, ["Linux D2s v5 with P10"], [179.58], "PE", "Adopt"],
      ["VPN diagnostics", "monitor", 0, ["Log Analytics ingestion"], [34.5], "OE", "Manage"],
    ],
  },
  assumption: "One zone-redundant active-active VpnGw2AZ runs 730 hours with two Standard IPs. Two branch devices form two connections and four tunnels within the included allowance. Each traffic GB crosses one regional peering and the internal balancer once. Include requests and replies in the total. Each Linux VM runs 730 hours with one P10.",
  inputs: [
    { label: "App traffic both ways (GB)", initial: 1000, min: 100, max: 100000, step: 100 },
    { label: "Spoke app VMs", initial: 2, min: 2, max: 100, step: 1 }, logInput,
  ],
  drafts: (region, [gb, hosts, audit]) => [
    meter(region, "Active-active VpnGw2AZ", "VPN Gateway", "VPN Gateway", "VpnGw2AZ", "VpnGw2AZ"),
    publicIps(region, 2),
    meter("Global", "Peering egress", "Virtual Network", "Virtual Network Peering", "Intra-Region", "Intra-Region Egress", 1, gb),
    meter("Global", "Peering ingress", "Virtual Network", "Virtual Network Peering", "Intra-Region", "Intra-Region Ingress", 1, gb),
    meter("Global", "Internal balancing rules", "Load Balancer", "Load Balancer", "Standard", "Standard Included LB Rules and Outbound Rules"),
    meter("Global", "Load-balanced data", "Load Balancer", "Load Balancer", "Standard", "Standard Data Processed", 1, gb),
    linux(region, hosts), logs(region, audit),
  ],
  route: {
    source: "Office user",
    steps: [
      { node: 0, boundary: "Branch perimeter", action: "The office router sends the private app packet through a healthy IPsec tunnel. The hub decrypts it and uses the spoke route." },
      { node: 1, boundary: "Hub to spoke", action: "Carry the original branch source across the peering. The spoke learns the return prefixes through gateway transit." },
      { node: 2, boundary: "Private frontend", action: "Match the spoke VIP on TCP 443 and select a healthy backend using the flow tuple." },
      { node: 3, boundary: "Application subnet", action: "Terminate TLS on the selected VM, validate the caller and return the response over the learned branch route." },
    ],
  },
  flow: {
    payloads: ["Encrypted branch traffic", "Routed private packet", "TLS connection", "Authenticated request", "Tunnel and route events"],
    gates: [["Branch routers", 0, "Approved IKE peers"], ["Network operator", 1, "Gateway transit settings"], ["Office user", 3, "TLS and app identity"]],
  },
  operations: {
    security: "Use unique IPsec keys per branch device, filter advertised prefixes at the branch and allow only the office CIDRs on the application port.",
    storage: "Keep each VM's P10 LRS disk replaceable. Preserve peer configuration, route filters and certificate versions independently of the hub.",
    ha: "Each branch device peers with both gateway instances. Place app VMs across zones where supported and verify the remaining ISP can carry the peak.",
    dr: "Rebuild a separate hub and app spoke from code. Establish replacement peers and validate private DNS before moving the office routes.",
  },
  network: {
    paths: [
      ["Office client", "HTTPS 443", "Branch edge", "Office LAN", "Resolve the private frontend and route only the app prefix", "Confirm the destination matches the internal VIP and no public listener is required."],
      ["Each branch router", "IKEv2 · UDP 500/4500", 0, "GatewaySubnet", "Build two IPsec tunnels per router with NAT traversal when needed", "Record both Azure public IPs per router and verify all four security associations."],
      ["Branch BGP peers", "TCP 179 inside IPsec", 0, "Routing boundary", "Advertise only approved, non-overlapping office prefixes", "Verify the learned routes from both devices and confirm that no default route is accepted."],
      [0, "Private IP", 1, "Peering pair", "Enable gateway transit in the hub and remote gateway use in the spoke", "Check the app NIC's effective office route has a virtual network gateway next hop."],
      [1, "TCP 443", 2, "Spoke subnet", "Route to the internal frontend and permit required forwarded traffic", "Confirm the same VIP is accessible from both branch devices and unreachable from a test network outside the policy."],
      [2, "TCP 443", 3, "Backend pool", "Preserve the office source and terminate TLS on the host", "Inspect the server access log for the original office address and validate the host certificate."],
    ],
    logs: ["VPN Gateway", "Tunnel and route diagnostic logs", "Correlate peer IP, prefix and route changes without storing connection secrets."],
    monitor: ["Connected BGP peers", "Peer count below four for five minutes", "Notify network operations and compare tunnel bytes on surviving paths."],
  },
  update: {
    title: "Prove gateway transit during a branch outage",
    change: "Run probes from both sides of the peering while one branch router is unavailable. Separate backend readiness failures from withdrawal of office prefixes.",
    reference: ["Configure VPN gateway transit", "https://learn.microsoft.com/en-us/azure/vpn-gateway/vpn-gateway-peering-gateway-transit"],
    paths: [
      ["Azure load balancer probe", "HTTPS 9443", 3, "Health listener", "Allow the AzureLoadBalancer service tag on the probe port", "Stop one readiness listener and confirm that new flows select a healthy host."],
      [3, "TLS reply", "Office client", "Return route", "Retain propagated routes and allow asymmetric tunnel selection", "Correlate a request ID across the outage and check that an appliance does not discard the return flow."],
    ],
    validate: "Disable one test branch router. Confirm two surviving tunnels, then require 100 successful new TLS requests within two minutes of route convergence.",
    controls: [0, 0, 6, 0],
    basis: "Add 6 GB of probe and route evidence at 200 MB per day for 30 days. Budget probe agents, alert rules and archive storage separately.",
  },
  book: {
    security: [
      ["Peer trust", "Use distinct branch credentials and agree on IKE parameters for each local network gateway.", "Rotate one test key while the second router carries traffic."],
      ["Transit rights", "Restrict peering edits to the connectivity team. Keep gateway route propagation on the spoke app subnet.", "Review the effective route table and confirm a workload operator cannot change gateway transit."],
      ["App protection", "Require application authentication even from a permitted office address.", "An anonymous request must fail authorization after a successful TLS handshake."],
    ],
    audit: [
      ["Tunnel diagnostics", "Record connection state, remote IP and negotiated policy changes.", "Match simultaneous drops on one device to its ISP event log."],
      ["BGP routes", "Capture additions, withdrawals and peer state with timestamps.", "Compare each new prefix against the branch address register."],
      ["Backend requests", "Log the request ID, private source and backend instance.", "Distinguish an unhealthy instance from a hub routing failure."],
    ],
    governance: [
      ["Network team", "Maintain the ASN, subnet and public peer inventory.", "Check overlaps before approving a new branch."],
      ["Branch owner", "Document independent ISP paths and escalation contacts.", "Attach quarterly failover traces for each device."],
      ["Application owner", "Set minimum backend capacity after a zone outage.", "Review probe results and peak response latency at each release."],
    ],
    data: "Keep the VNet plan, BGP configuration and branch device backups in restricted version control. Store IPsec credentials separately and remove customer payloads from diagnostics.",
    availability: ["One branch ISP fails during a transfer.", "Withdraw its routes and repeat a resumable download across the remaining device.", "The download completes with a matching checksum and no unauthorized prefix appears."],
    recovery: [
      "Record branch device configurations, standby CIDRs and the latest verified app image.",
      "Deploy the recovery gateway and spoke, then establish both branch connections with lower routing preference.",
      "Verify DNS, probe health and application authentication from a test office subnet.",
      "Promote the tested route. Restore original routing preference only after the original hub passes the same checks.",
    ],
    extra: "Allow for a second gateway, public IPs, secondary app instances and branch equipment during a regional recovery exercise.",
    scenario: { name: "Triple branch traffic", index: 0, value: 3000, rationale: "Check both peering ends and the load balancer against a larger office rollout. Recheck peak throughput separately." },
  },
  controlSources: [3, 3],
};

// Public Azure DNS uses geographic meters. The product has separate public
// and private hosted zone rates and the query meter is in millions.
const dns = (role: string, sku: "Private" | "Private Resolver", name: string, usage = 1) => ({
  ...meter("zone1", role, "Azure DNS", "Azure DNS", sku, name, 1, usage), lockRegion: true,
});
const dnsDesign: Workload = {
  id: "private-dns", region: "eastus", category: "infrastructure",
  design: {
    title: "Hybrid DNS and Private Link",
    purpose: "Resolve a private Blob endpoint from on-premises and return corporate lookups from Azure using DNS Private Resolver.",
    owner: "Enterprise naming services", environment: "production",
    source: "https://learn.microsoft.com/en-us/azure/architecture/networking/architecture/azure-dns-private-resolver",
    waf: "Test name resolution and TLS separately. A private address in a DNS response does not prove that the storage firewall or data permissions are correct.",
    caf: "Manage one authoritative private zone per service namespace and assign endpoint zone groups to its resource ID across subscriptions.",
    lever: "Share the resolver across connected spokes and count queries that reach the hosted zone after caching. Separate DNS traffic from Blob data volume.",
    exclusions: "Requires existing private connectivity and corporate DNS. Add VPN or ExpressRoute, peering, storage operations, record sets over the allowance, security policies and any second resolver region.",
    nodes: [
      ["Inbound resolver", "network", -1, ["Inbound DNS endpoint"], [180], "RE", "Ready"],
      ["Private DNS zone", "network", 0, ["Private Blob zone", "Private DNS queries"], [0.5, 4], "SE", "Govern"],
      ["Blob endpoint", "network", 1, ["Blob private endpoint", "Private Link reads", "Private Link writes"], [7.3, 8, 2], "SE", "Secure", true],
      ["Private storage", "blob", 2, ["Private Hot LRS data"], [10.4], "RE", "Adopt"],
      ["Outbound resolver", "network", 0, ["Outbound DNS endpoint", "Corporate suffix ruleset"], [180, 2.5], "PE", "Ready"],
      ["DNS and Blob audit", "monitor", 3, ["Log Analytics ingestion"], [34.5], "OE", "Manage"],
    ],
  },
  assumption: "Use one inbound and one outbound endpoint plus one ruleset for a full month. DNS uses public Azure Zone 1 rates independently of the selected region. Sovereign clouds need their own quote. One private Blob zone serves one endpoint for 730 hours. Model 80% of Private Link bytes as reads and 20% as writes. Diagnostics ingest 20 GB.",
  inputs: [
    { label: "Private queries (millions)", initial: 10, min: 1, max: 1000, step: 1 },
    { label: "Private Link traffic (GB)", initial: 1000, min: 100, max: 100000, step: 100 },
    { label: "Stored Blob data (GB)", initial: 500, min: 100, max: 50000, step: 100 },
  ],
  drafts: (region, [millions, gb, stored]) => [
    dns("Inbound DNS endpoint", "Private Resolver", "Private Resolver Inbound Endpoint"),
    dns("Private Blob zone", "Private", "Private Zone"),
    dns("Private DNS queries", "Private", "Private Queries", millions),
    meter("Global", "Blob private endpoint", "Virtual Network", "Virtual Network Private Link", "Standard", "Standard Private Endpoint"),
    meter("Global", "Private Link reads", "Virtual Network", "Virtual Network Private Link", "Standard", "Standard Data Processed - Ingress", 1, gb * 4 / 5),
    meter("Global", "Private Link writes", "Virtual Network", "Virtual Network Private Link", "Standard", "Standard Data Processed - Egress", 1, gb / 5),
    { kind: "storage", role: "Private Hot LRS data", group: "Data", region, access: "Hot", redundancy: "LRS", gb: stored },
    dns("Outbound DNS endpoint", "Private Resolver", "Private Resolver Outbound Endpoint"),
    dns("Corporate suffix ruleset", "Private Resolver", "Private Resolver DNS Forwarding Ruleset"),
    logs(region, 20),
  ],
  route: {
    source: "On-premises client",
    steps: [
      { node: 0, boundary: "Corporate DNS", action: "The local resolver forwards blob.core.windows.net queries to the hub inbound address over private connectivity." },
      { node: 1, boundary: "Linked private zone", action: "Follow the service alias into privatelink.blob.core.windows.net. Resolve the endpoint record and return its private IP through corporate DNS." },
      { node: 2, via: "source", boundary: "Private service subnet", action: "Open a separate HTTPS connection to the returned address using the original storage hostname for TLS." },
      { node: 3, boundary: "Storage data plane", action: "Validate the caller's token and container permissions before serving the object. DNS carries no file content." },
    ],
  },
  flow: {
    payloads: ["Forwarded Blob query", "Private address record", "Zone group registration", "Authorized Blob request", "Corporate suffix query", "Read and denial records"],
    gates: [["Corporate DNS", 0, "Allowed forwarders"], ["Endpoint operator", 1, "Scoped record updates"], ["Blob reader", 3, "Container data role"]],
  },
  operations: {
    security: "Use separate delegated resolver subnets and a separate private endpoint subnet. Restrict resolver access to trusted networks, disable public storage access and require Entra authorization.",
    storage: "The baseline holds 500 GB of Hot LRS Blob data. Export the zone links, forwarding rules and endpoint zone groups with the infrastructure configuration.",
    ha: "Use two independent local forwarders and monitor DNS responses over both paths. A single regional resolver does not protect against a regional outage.",
    dr: "Preplan a second hub with its own resolver addresses. Validate the replacement storage endpoint before changing forwarding targets or DNS records.",
  },
  network: {
    paths: [
      ["Corporate DNS", "UDP and TCP 53", 0, "Hub inbound subnet", "Forward the normal Azure service suffix over VPN or ExpressRoute", "Resolve an uncached account name through each corporate server. Repeat using TCP."],
      [0, "Azure DNS lookup", 1, "Hub VNet link", "Use the hub-linked privatelink.blob.core.windows.net zone", "Check the alias chain and confirm the A record matches the approved endpoint NIC."],
      ["On-premises client", "HTTPS 443", 2, "Endpoint subnet", "Route the resolved private address over the hybrid link", "Confirm the TLS hostname is the storage account's original service name."],
      [2, "Private Link", 3, "Blob subresource", "Require an approved endpoint connection and a scoped data role", "Read one authorized Blob and confirm a second container denies the same identity."],
      ["Spoke DNS client", "UDP and TCP 53", "Azure DNS", "Ruleset link", "Use Azure-provided DNS and match only the corporate suffix", "Query a corporate record, then confirm a public name does not reach the office DNS servers."],
      ["Azure DNS", "Forwarding rule", 4, "Outbound subnet", "Associate the ruleset with the dedicated outbound endpoint", "Confirm no forwarding rule sends a query back to its originating resolver."],
      [4, "UDP and TCP 53", "Corporate DNS", "Private return path", "Allow the outbound subnet on both corporate resolvers", "Check the observed source address and test resolution with either corporate target offline."],
    ],
    logs: ["Corporate DNS probes and Blob access", "Probe latency, answer class and storage status", "Retain correlation IDs and redact private names in shared dashboards."],
    monitor: ["Endpoint probe results", "Two consecutive public answers or timeouts", "Page the DNS owner and check the zone group, link and inbound route before changing records."],
  },
  update: {
    title: "Verify private DNS after endpoint replacement",
    change: "Attach the endpoint's DNS zone group to the shared zone. Check the private answer from the office and a linked spoke before retiring a previous address.",
    reference: ["Private endpoint DNS integration", "https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-dns-integration"],
    paths: [
      [2, "Zone group update", 1, "Record management", "Associate the Blob subresource with the approved zone", "In a test account, recreate the endpoint and compare the managed record with its new NIC address."],
      ["Spoke probe", "HTTPS 443", 2, "Cross-VNet validation", "Link the spoke to the same zone and validate its private route", "Check a test object through the account hostname after the old record TTL expires."],
    ],
    validate: "After one TTL, require 20 successful lookups from each location, zero stale or public answers and a denied read from outside the authorized networks.",
    controls: [0, 0, 3, 0],
    basis: "Add 3 GB for 30 days of extra DNS and HTTPS probe results at 100 MB per day. Probe compute and overlapping endpoint hours need separate estimates.",
  },
  book: {
    security: [
      ["Inbound DNS", "Only managed corporate resolvers should forward queries to the inbound IP.", "Validate both UDP and TCP from trusted resolvers and confirm an unrelated subnet cannot forward."],
      ["Record management", "Separate private endpoint approval from authority to change zone links and DNS records.", "Confirm a storage contributor cannot redirect another team's hostname."],
      ["Container scope", "Assign readers at the required container scope and restrict the account's public network access.", "Test an authenticated read from outside the private network and a denied cross-container read."],
    ],
    audit: [
      ["Zone activity", "Capture record changes, VNet links and endpoint zone group operations.", "Trace each changed private address to a deployment or endpoint replacement."],
      ["Resolution probes", "Collect resolver identity, response code and latency from office and spoke probes.", "Compare answers after TTL expiry to separate stale cache entries from incorrect links."],
      ["Storage access", "Record Blob read outcomes and requester identities without query strings or SAS tokens.", "Investigate successful reads following an unexpected DNS change."],
    ],
    governance: [
      ["DNS owner", "Maintain a single designated zone for each private namespace.", "Review duplicate zones and dangling links monthly."],
      ["Connectivity team", "Maintain delegated subnet ranges and forwarding targets.", "Recheck the route and loop tests on every network change."],
      ["Storage owner", "Approve each endpoint connection and container role assignment.", "Reconcile the endpoint inventory with application ownership each quarter."],
    ],
    data: "Keep a versioned copy of resolver and zone configuration. Recover Blob contents from protected copies separately. Reconcile automatically managed DNS records with current endpoint addresses.",
    availability: ["The first corporate DNS target becomes unavailable.", "Block the first target in a drill and issue fresh corporate queries from a linked spoke.", "The alternate resolves ten new names within the agreed timeout without a forwarding loop."],
    recovery: [
      "Export forwarding rules, links and the private service inventory. Record the maximum cached TTL.",
      "Rebuild the resolver subnets and endpoints in the recovery hub, then link zones and create replacement endpoint groups.",
      "Test name resolution over a separate forwarding path and read an authorized object from restored storage.",
      "Change production forwarders in stages. Verify cached answers expire before retiring either endpoint during failback.",
    ],
    extra: "Include the second resolver pair, routing, protected object copies, standby endpoints and temporary DNS probes in a recovery budget.",
    scenario: { name: "Expand to 100 million private queries", index: 0, value: 100, rationale: "Compare the variable hosted query cost with the unchanged resolver endpoint fees." },
  },
  controlSources: [2, 3],
};

const nat: Workload = {
  id: "secure-egress", region: "eastus", category: "infrastructure",
  design: {
    title: "Controlled outbound access with NAT Gateway",
    purpose: "Give private workers a predictable source IP pool for a partner API. Price outbound bandwidth and both directions of NAT processing.",
    owner: "Integration platform", environment: "production",
    source: "https://learn.microsoft.com/en-us/azure/nat-gateway/secure-nat-gateway",
    waf: "Run a peak connection test against one partner destination. Record connection failures, retries and the improvement from connection reuse before adding IPs.",
    caf: "Assign the public addresses to the integration service and require partner approval before changing the source pool or the subnet default route.",
    lever: "Use persistent connections and batch small calls. Reducing reply size saves NAT processing while reducing request bytes also lowers internet egress.",
    exclusions: "Add partner fees, inspection, DNS filtering and backup if required. The Standard SKU baseline uses worker telemetry. It excludes native StandardV2 NAT flow logs and a second gateway.",
    nodes: [
      ["Private workers", "vm", -1, ["Linux D2s v5 with P10"], [179.58], "PE", "Adopt"],
      ["NAT Gateway", "network", 0, ["Standard NAT hours", "NAT bytes both ways"], [32.85, 58.5], "RE", "Ready"],
      ["Public IP pool", "network", 1, ["Static public IPv4"], [7.3], "SE", "Secure"],
      ["Internet transfer", "network", 2, ["Outbound API bytes"], [78.3], "CO", "Plan"],
      ["Worker diagnostics", "monitor", 0, ["Log Analytics ingestion"], [34.5], "OE", "Manage"],
    ],
  },
  assumption: "Two D2s v5 Linux workers, one P10 each and one Standard NAT gateway with static IPv4 addresses run for 730 hours. Count request and response GB for NAT. Only outbound GB enter internet transfer tiers. Assume the first 100 GB allowance is available and 20 GB of worker logs.",
  inputs: [
    { label: "Outbound requests (GB)", initial: 1000, min: 100, step: 100, max: 100000 },
    { label: "Inbound replies (GB)", initial: 300, min: 10, step: 10, max: 100000 },
    { label: "Static IPv4 addresses", initial: 2, min: 1, step: 1, max: 16 },
  ],
  drafts: (region, [outbound, replies, ips]) => [
    linux(region, 2),
    meter("Global", "Standard NAT hours", "NAT Gateway", "NAT Gateway", "Standard", "Standard Gateway"),
    meter("Global", "NAT bytes both ways", "NAT Gateway", "NAT Gateway", "Standard", "Standard Data Processed", 1, outbound + replies),
    publicIps(region, ips),
    { kind: "bandwidth", role: "Outbound API bytes", group: "Networking", region, mode: "internet", gb: outbound },
    logs(region, 20),
  ],
  route: {
    source: "Scheduled export",
    steps: [
      { node: 0, boundary: "Private subnet", action: "Load an approved batch and start an authenticated HTTPS request to the partner address permitted by the subnet rules." },
      { node: 1, boundary: "Outbound translation", action: "The effective Internet route sends the connection through the attached NAT gateway. Allocate a source port for this flow." },
      { node: 2, boundary: "Partner allowlist", action: "Translate the worker address to one of the configured public IPs. The partner must accept every address in the pool." },
      { node: 3, boundary: "Partner endpoint", action: "Deliver the encrypted request through the Microsoft network. The response follows existing translation state back to the worker." },
    ],
  },
  flow: {
    payloads: ["Export request", "Source translation", "Public source tuple", "Partner HTTPS upload", "Attempt and latency data"],
    gates: [["Export scheduler", 0, "Approved job identity"], ["Worker subnet", 1, "Permitted destinations"], ["Partner operator", 2, "Complete IP allowlist"]],
  },
  operations: {
    security: "Apply destination and port restrictions before translation. NAT does not inspect content. Require partner authentication and reject invalid server certificates.",
    storage: "Use two P10 LRS OS disks for replaceable workers. Keep retry records and partner receipts in a separately protected application store.",
    ha: "Both workers use one Standard gateway, a shared zone dependency. Evaluate StandardV2 with compatible IPs for zone redundancy where available.",
    dr: "Preapprove a distinct recovery IP pool with the partner. Resume from the last accepted batch ID only after a test request succeeds.",
  },
  network: {
    paths: [
      [0, "DNS 53", "Approved resolver", "Worker subnet", "Resolve the partner host through managed DNS", "Check all returned addresses against approved destination ranges and verify certificate names."],
      [0, "TCP 443", 1, "Subnet association", "Use an explicit outbound method with an Internet next hop", "Confirm the effective route does not direct the partner prefix to an appliance or a VPN gateway."],
      [1, "SNAT", 2, "Translation pool", "Associate only approved Standard static addresses", "Compare the attached address list with the partner policy and sample the translated source on new connections."],
      [2, "HTTPS 443", "Partner API", "Internet boundary", "Authenticate each upload with a short-lived credential", "Confirm an approved source with an expired credential cannot submit data."],
      ["Partner API", "Established response", 0, "NAT return mapping", "Admit only replies matching a worker-initiated flow", "Validate the receipt ID at the worker and confirm there is no inbound listener on the public addresses."],
    ],
    logs: ["Worker HTTP traces", "Attempt ID, duration and status class", "Exclude tokens and request content. Correlate retry bursts with gateway connection metrics."],
    monitor: ["Failed SNAT connections", "Any sustained failures across five minutes", "Check connection reuse, destination concentration and partner errors before expanding the pool."],
  },
  update: {
    title: "Keep credential retrieval off the internet",
    change: "Use a managed identity and a Key Vault private endpoint to fetch partner credentials. Keep the partner's public traffic on the NAT path.",
    reference: ["Key Vault with Private Link", "https://learn.microsoft.com/en-us/azure/key-vault/general/private-link-service"],
    paths: [
      [0, "HTTPS 443", "Vault private endpoint", "Private secret path", "Resolve the vault name privately and authorize the worker identity", "Verify the worker can read only the assigned credential and no vault request uses a public IP."],
      ["Credential owner", "HTTPS 443", "Key Vault", "Rotation boundary", "Publish a replacement version under a separate identity", "Rotate a test secret and verify both workers reload it before revoking the old version."],
    ],
    validate: "Disable public vault access, rotate the test credential and submit 20 new batches. Require 20 accepted receipts and no unapproved source address at the partner.",
    controls: [1, 1, 0, 0],
    basis: "Add one vault private endpoint and a monthly budget of 10,000 Standard vault operations. Include private DNS, endpoint data processing and certificate charges separately.",
  },
  book: {
    security: [
      ["Job identity", "Give each exporter only the source and credential permissions its batch requires.", "A test identity outside the exporter group must fail to load the job."],
      ["Outbound rules", "Permit the partner network on TCP 443 and required platform traffic. Restrict other destinations at the subnet.", "Make a connection to an unapproved test destination and confirm the network rule blocks it."],
      ["Source approval", "Ask the partner to restrict its endpoint to the registered IP pool and validate client credentials.", "Verify an unregistered test address is denied even with a valid test credential."],
    ],
    audit: [
      ["Address changes", "Collect NAT associations, public IP edits and route changes from the Activity Log.", "Match the change time to the partner allowlist update."],
      ["Worker traces", "Log batch IDs, attempt counts and response classes without personal data.", "Identify retries with no matching partner receipt."],
      ["Partner access", "Request translated source IP, time and transaction ID for the test export.", "Reconcile observed addresses against the approved pool."],
    ],
    governance: [
      ["Integration owner", "Define an idempotency key and a retry ceiling.", "Check duplicate receipt counts each release."],
      ["Network owner", "Approve outbound routes and the address inventory.", "Review effective routes and allowlist drift monthly."],
      ["Cost owner", "Separate inbound reply bytes from outbound internet GB.", "Reconcile both directions against NAT usage on each invoice."],
    ],
    data: "Preserve batch IDs and acknowledged offsets outside the worker disks. Never store partner tokens or raw exports in HTTP traces.",
    availability: ["A worker opens a new connection for every message during a burst.", "Simulate the burst in a test environment, then enable connection pooling and bounded retries.", "Meet the agreed throughput for 15 minutes with zero dropped batches or duplicate receipts."],
    recovery: [
      "Register recovery addresses and replicate job checkpoints to the recovery environment.",
      "Create the recovery subnet and NAT association, then deploy workers with scheduling paused.",
      "Verify the observed source at the partner and reconcile the last acknowledged batch.",
      "Enable one scheduler only. Drain it and synchronize the checkpoint before switching back.",
    ],
    extra: "Budget for a standby gateway, its IP pool, job storage and temporary overlap during a change of partner allowlists.",
    scenario: { name: "Increase partner reply volume", index: 1, value: 1500, rationale: "Larger responses increase processed NAT bytes while the outbound bandwidth meter stays unchanged." },
  },
  controlSources: [0, 0],
};

const bastion: Workload = {
  id: "bastion", region: "eastus", category: "infrastructure",
  design: {
    title: "Azure Bastion and just-in-time VM access",
    purpose: "Give administrators temporary SSH access to private Linux VMs through Bastion Standard, Microsoft Entra ID and Defender for Servers Plan 2.",
    owner: "Privileged access team", environment: "production",
    source: "https://learn.microsoft.com/en-us/azure/bastion/secure-bastion",
    waf: "Test a valid login, an expired access window and a missing VM login role. Verify that no operator needs a public IP on a target VM.",
    caf: "Separate permission to request temporary access from the ability to change network rules, assign roles or edit access evidence.",
    lever: "Share the base Bastion deployment among authorized hosts. Measure concurrent sessions before purchasing extra scale units and reconcile existing Defender coverage.",
    exclusions: "Add Entra licensing, extra Bastion scale units, VM outbound connectivity, backup and extended retention. Standard includes connection metadata. Native session recording requires a separate Premium design.",
    nodes: [
      ["Bastion public IP", "network", -1, ["Static public IPv4"], [3.65], "SE", "Ready"],
      ["Bastion Standard", "network", 0, ["Bastion base deployment", "Bastion outbound traffic"], [211.7, 8.265], "RE", "Adopt"],
      ["Private Linux VMs", "vm", 1, ["Linux D2s v5 with P10"], [359.16], "PE", "Ready"],
      ["Defender for Servers", "catalog", 2, ["Plan 2 protected hosts"], [58.4], "SE", "Secure", true],
      ["Access evidence", "monitor", 1, ["Log Analytics ingestion"], [34.5], "OE", "Govern"],
    ],
  },
  assumption: "One Standard deployment includes two instances and one separately billed public IP for 730 hours. Count 100 GB outbound by default with the first 5 GB included. Each private VM includes a D2s v5 Linux host, a P10 OS disk and 730 hours of Defender Plan 2. Enter billable diagnostics before the workspace allowance, after eligible Defender benefits.",
  inputs: [
    { label: "Protected Linux VMs", min: 1, initial: 4, max: 200, step: 1 },
    { label: "Bastion data out (GB)", min: 10, initial: 100, max: 10000, step: 10 }, logInput,
  ],
  drafts: (region, [hosts, gb, audit]) => [
    publicIps(region, 1),
    meter(region, "Bastion base deployment", "Azure Bastion", "Azure Bastion", "Standard", "Standard Gateway"),
    meter(region, "Bastion outbound traffic", "Azure Bastion", "Azure Bastion", "Standard", "Standard Data Transfer Out", 1, gb),
    linux(region, hosts),
    meter(region, "Plan 2 protected hosts", "Microsoft Defender for Cloud", "Microsoft Defender for Servers", "Standard P2", "Standard P2 Node", hosts, 1, "Security"),
    logs(region, audit),
  ],
  route: {
    source: "Authorized administrator",
    steps: [
      { node: 0, boundary: "Management edge", action: "After approval and MFA, use the browser to reach the Bastion public address over TLS. No target VM has a public SSH listener." },
      { node: 1, boundary: "AzureBastionSubnet", action: "Authorize the Bastion connection and open a separate SSH session from the dedicated subnet to the selected private address." },
      { node: 2, boundary: "Temporary SSH rule", action: "The VM subnet admits the Bastion source during the approved window. Enforce the operator's guest login rights and record the session." },
    ],
  },
  flow: {
    payloads: ["Admin TLS session", "Brokered SSH", "Private shell session", "Temporary network rule", "Connection evidence"],
    gates: [["Administrator", 1, "MFA and scoped Azure access"], ["JIT requester", 3, "Time-limited source range"], ["Linux operator", 2, "Guest login role"]],
  },
  operations: {
    security: "Use a dedicated AzureBastionSubnet of /26 or larger. Restrict target SSH to the Bastion subnet during approved windows and remove broader permanent allows.",
    storage: "Include one P10 LRS OS disk per Linux VM. Export security evidence to an independently controlled destination with a retention policy.",
    ha: "Check zone support for the location, gateway and IP. Test new session capacity during maintenance. The two included instances are not a regional recovery solution.",
    dr: "Prepare an alternate administration path in the recovery region. Confirm role activation and access evidence before restoring operator access to recovered VMs.",
  },
  network: {
    paths: [
      ["Privileged workstation", "HTTPS 443", "Microsoft Entra ID", "Identity boundary", "Require strong MFA and managed devices for privileged actions", "Check a denied sign-in from a noncompliant test device."],
      ["Administrator browser", "TLS 443", 0, "Public management edge", "Allow the approved admin network to reach the Bastion endpoint", "Test portal access from an approved workstation and verify direct SSH to the public IP is unavailable."],
      [0, "TCP 443", 1, "AzureBastionSubnet", "Preserve required Bastion management and health rules", "Confirm Bastion resource health after applying the documented subnet NSG requirements."],
      ["GatewayManager", "TCP 443", 1, "Platform management", "Allow service management from the GatewayManager service tag", "Review the full required NSG rule set including load balancer probes and internal communication."],
      [1, "SSH 22", 2, "Private VM subnet", "Authorize only the Bastion subnet during the temporary window", "Check the guest sees a private Bastion source and an unapproved spoke cannot connect."],
      [1, "Diagnostic export", 4, "Audit boundary", "Send BastionAuditLogs to the security workspace", "Correlate a test connection with its target IP and guest authentication event."],
    ],
    logs: ["BastionAuditLogs, JIT events and guest authentication", "Session time, operator and private target", "Restrict workspace readers and correlate the approved window with the guest login."],
    monitor: ["Privileged login without a matching approval", "One unmatched session after allowing for ingestion delay", "Notify security operations and check JIT state, login roles and effective NSG priorities."],
  },
  update: {
    title: "Verify temporary SSH access expires",
    change: "Request access for the Bastion subnet CIDR through Defender for Cloud. The target sees the Bastion source. Keep guest authentication independent from the temporary network rule.",
    reference: ["Enable just-in-time machine access", "https://learn.microsoft.com/en-us/azure/defender-for-cloud/enable-just-in-time-access"],
    paths: [
      ["JIT requester", "HTTPS 443", 3, "Management API", "Request TCP 22 for one target and the approved Bastion subnet", "Reject any request for an unrestricted source or a duration beyond the approved maximum."],
      [3, "Azure Resource Manager", "Target NSG", "Temporary access rule", "Limit the exception by source, destination, port and time", "Check the effective rule before, during and after expiry. Existing sessions may persist until closed."],
    ],
    validate: "Open a 30-minute test window. Establish one SSH session and close it. Confirm that three new attempts fail after expiry and that all approvals and attempts can be reconciled.",
    controls: [0, 0, 5, 0],
    basis: "Add 5 GB for 50,000 monthly access and guest events averaging 100 KB per event bundle. Defender Plan 2 is already priced. Add long-term retention or SIEM processing separately.",
  },
  book: {
    security: [
      ["Operator identity", "Grant only required read and connection rights on Bastion, VM, NIC and relevant network resources. Use separate privileged accounts.", "Verify a reader without VM login rights cannot enter a guest."],
      ["Temporary rule", "Use a request-only role. Preconfigure the permitted source subnet and duration in the JIT policy.", "Inspect effective rules for any higher-priority allow that bypasses the window."],
      ["Guest access", "Use supported Entra SSH login with the appropriate VM login role and protect host keys.", "Confirm a standard login cannot elevate without separate authorization."],
    ],
    audit: [
      ["Bastion diagnostics", "Collect session start and end, target and protocol metadata.", "Trace an unexpected target back to the connecting identity."],
      ["Defender and Activity Log", "Retain JIT requests, requestor, approved source, expiry and network rule changes.", "Identify any manual allow rule remaining after approval expires."],
      ["Linux authentication", "Record accepted and denied logins plus administrative elevation events.", "Investigate successful new sessions outside the approved window."],
    ],
    governance: [
      ["Identity owner", "Require a ticket for privileged role activation.", "Review standing assignments and emergency accounts every month."],
      ["Network owner", "Protect the dedicated Bastion range and block VM public IP creation.", "Check policy compliance and permanent management rules weekly."],
      ["Audit owner", "Protect log export, access history and retention configuration.", "Reconcile a sample of approved sessions with guest evidence quarterly."],
    ],
    data: "Bastion metadata is a connection record. Collect guest actions independently. Preserve the VM image, guest configuration and critical state outside replaceable OS disks.",
    availability: ["A management session drops during a change.", "Close the client and reconnect while the approval remains valid. Check the previous operation before resuming.", "Regain access within five minutes with no permanent NSG exception or duplicated change."],
    recovery: [
      "Document the alternate management network, approved images and break-glass procedure outside the affected subscription.",
      "Deploy Bastion and its dedicated subnet, then recover target VMs, login extensions, network policy and logging.",
      "Activate a test operator, request access and verify a private SSH session and its subsequent denial after expiry.",
      "Restore routine access through the validated path, revoke temporary exceptions and review emergency activity before failback.",
    ],
    extra: "Include alternate Bastion hours, recovery IPs, spare host capacity, backup restore charges and replicated access logs.",
    scenario: { name: "Extend JIT coverage to twelve VMs", index: 0, value: 12, rationale: "Add eight protected Linux VMs and disks while retaining the same gateway. Verify peak session concurrency before relying on the base instances." },
  },
  controlSources: [2, 2],
};

export const networks: Workload[] = [vpn, dnsDesign, nat, bastion];
