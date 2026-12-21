import type { Workload } from "./types";

const circuit = "Standard 1 Gbps circuit";
const transfer = "Metered data transfer out";
const gateway = "ErGw2AZ gateway";
const endpoint = "Blob private endpoint";
const reads = "Private Link ingress · Blob reads";
const writes = "Private Link egress · Blob writes";
const capacity = "Blob capacity · Hot ZRS";
const logs = "Log Analytics ingestion";

export const expressroute: Workload[] = [{
  id: "expressroute",
  category: "infrastructure",
  region: "eastus",
  design: {
    title: "ExpressRoute hybrid connectivity",
    owner: "Hybrid networking",
    environment: "production",
    purpose: "Connect an on-premises network to Azure Storage over private peering. Follow both BGP paths from customer routers to the Microsoft edge, then through a zone-redundant gateway to a Blob private endpoint.",
    source: "https://learn.microsoft.com/en-us/azure/expressroute/expressroute-routing",
    waf: "Run a continuous authenticated Blob read while withdrawing one link at a time. Record packet loss, route convergence, failed reads and throughput on the surviving path.",
    caf: "Give the connectivity subscription owner control of circuit authorizations. Record the provider, peering site, access paths, ASN, VLAN and IP allocations before linking a VNet.",
    lever: "Compare billed outbound GB with the provider invoice. A second circuit adds its monthly charge and carrier fees. Divide the same workload traffic between the paths without doubling data volumes.",
    exclusions: "Obtain separate quotes for carrier access, cross-connects, routers, installation and support. Existing hybrid DNS is assumed. Blob transactions, backup, alerts, long-term retention, VPN and a recovery region are outside this estimate.",
    nodes: [
      ["ExpressRoute circuit", "network", -1, [circuit, transfer], [436, 50], "RE", "Ready"],
      [gateway, "network", 0, [gateway], [461.36], "PE", "Ready"],
      ["Private endpoint", "network", 1, [endpoint, reads, writes], [7.30, 20, 1], "SE", "Secure"],
      ["Blob Storage", "blob", 2, [capacity], [26], "RE", "Adopt"],
      ["Log Analytics", "monitor", 1, [logs], [34.50], "OE", "Manage"],
    ],
  },
  assumption: "Each Standard metered 1 Gbps circuit includes two active links at one peering location. Select the billing zone of the provider handoff independently of the gateway region. This estimate uses one billing zone for both sites. Confirm that each site and the VNet are in the same geopolitical area. One ErGw2AZ gateway and one private endpoint run for 730 hours. Enter total monthly traffic across all circuits. Blob reads incur ExpressRoute outbound and Private Link ingress. Blob writes incur Private Link egress. ExpressRoute includes inbound traffic.",
  inputs: [
    { label: "ExpressRoute circuits", initial: 1, min: 1, max: 2, step: 1 },
    { label: "Azure outbound · Blob reads (GB)", initial: 2000, min: 100, max: 300000, step: 100 },
    { label: "Log ingestion (GB)", initial: 20, min: 10, max: 5000, step: 10 },
    { label: "Azure inbound · Blob writes (GB)", initial: 100, min: 10, max: 300000, step: 10 },
    { label: "Average Blob storage (GB)", initial: 1000, min: 100, max: 1000000, step: 100 },
    { label: "ExpressRoute billing zone", initial: 1, min: 1, max: 4, step: 1 },
  ],
  drafts(region, [circuits, outbound, ingestion, inbound, storage, zone]) {
    const meter = { kind: "meter", region, quantity: 1, usage: 1, hoursPerMonth: 730 };
    // The provider handoff sets the commercial zone. Moving the VNet must
    // never silently move either of these two circuit meters to a region.
    const er = { ...meter, group: "Connectivity", serviceName: "ExpressRoute", serviceFamily: "Networking" };
    const handoff = { ...er, region: `zone${zone}`, lockRegion: true, productName: "ExpressRoute", skuEquals: "1 Gbps Metered Data" };
    const link = { ...meter, region: "Global", lockRegion: true, group: "Private access", serviceName: "Virtual Network",
      serviceFamily: "Networking", productName: "Virtual Network Private Link", skuEquals: "Standard" };
    return [
      { ...handoff, role: circuit, meterName: "Standard Metered Data 1 Gbps Circuit", quantity: circuits },
      { ...handoff, role: transfer, meterName: "Metered Data - Data Transfer Out", usage: outbound },
      { ...er, role: gateway, productName: "ExpressRoute Gateway", skuEquals: "ErGw2AZ", meterName: "ErGw2AZ Gateway" },
      { ...link, role: endpoint, meterName: "Standard Private Endpoint" },
      // Private Link measures direction from the VNet's perspective. A Blob
      // read travels into the VNet, then out of Azure over ExpressRoute.
      { ...link, role: reads, meterName: "Standard Data Processed - Ingress", usage: outbound },
      { ...link, role: writes, meterName: "Standard Data Processed - Egress", usage: inbound },
      { kind: "storage", role: capacity, group: "Data", region, access: "Hot", redundancy: "ZRS", gb: storage },
      { ...meter, role: logs, group: "Operations", serviceName: "Log Analytics", serviceFamily: "Management and Governance",
        meterName: "Analytics Logs Data Ingestion", usage: ingestion },
    ];
  },
  route: {
    source: "On-premises client",
    steps: [
      { node: 0, boundary: "Provider handoff", action: "Resolve the Blob host to 10.20.1.4. Send HTTPS over either active private peering path through the provider to a Microsoft edge router." },
      { node: 1, boundary: "GatewaySubnet", action: "The circuit connection carries traffic into the hub VNet through ErGw2AZ. Verify the return route to 10.10.0.0/16 on both peers." },
      { node: 2, boundary: "Private Link", action: "Reach the approved Blob endpoint at 10.20.1.4 in the workload subnet. Validate the certificate against the normal storage host name." },
      { node: 3, boundary: "Container permissions", action: "Blob Storage authorizes the Microsoft Entra identity and returns the requested object. The client checks the object version and checksum." },
    ],
  },
  flow: {
    payloads: ["Private peering traffic", "Routed HTTPS", "Private Blob request", "Authorized object", "Gateway events"],
    gates: [
      ["Network operator", 0, "Provider and circuit authorization"],
      ["Customer edge routers", 1, "Approved private prefixes"],
      ["Blob client", 3, "TLS and container access"],
    ],
  },
  operations: {
    security: "Private peering leaves payload encryption to the workload. Require HTTPS and Microsoft Entra authorization. Restrict route advertisements on the customer edge and deny public storage access.",
    storage: "The starting workload holds 1,000 GB of Hot ZRS blobs. Keep version history, recovery copies and diagnostic archives under distinct retention policies. Add their storage and transaction charges separately.",
    ha: "One circuit survives a link failure when both customer paths work. A site outage can still disconnect it. Test both links at the full expected workload and use separate provider paths to a second peering location for site resilience.",
    dr: "A second circuit can still depend on the same gateway region. Rehearse a regional recovery using a separately funded VNet, gateway, DNS, private endpoint and restored data. Check data age before switching clients.",
  },
  network: {
    paths: [
      ["Connectivity owner", "Azure control plane", 0, "Carrier order", "Choose Standard, metered data and a supported peering site",
        "Send the service key to the selected carrier through an approved channel. Check that the circuit is Enabled and provider status is Provisioned. Confirm physically separate last-mile paths."],
      ["Customer router A", "eBGP · TCP 179", "Microsoft edge A", "Private peering A", "Use VLAN 210 and 10.254.0.0/30",
        "For a Layer 2 handoff, peer 10.254.0.1 in customer AS 65010 with 10.254.0.2 in Microsoft AS 12076. Verify ARP, established BGP and the advertised 10.10.0.0/16 prefix."],
      ["Customer router B", "eBGP · TCP 179", "Microsoft edge B", "Private peering B", "Use the same VLAN and a distinct 10.254.0.4/30",
        "Peer 10.254.0.5 with 10.254.0.6. Confirm both sessions learn 10.20.0.0/16 after the gateway connects. Check for unexpected default routes before enabling traffic."],
      ["VNet operator", "Azure control plane", 1, "Hub 10.20.0.0/16", "Reserve GatewaySubnet 10.20.0.0/26 for the gateway",
        "Use an auto-assigned public IP with ErGw2AZ. Keep route propagation enabled. Exclude NSGs and default user-defined routes from GatewaySubnet. Verify gateway deployment succeeds."],
      [1, "Circuit connection", 0, "Resource ownership", "Link the gateway to the provisioned circuit",
        "Across subscriptions, redeem one authorization per connection using the circuit resource ID. Confirm Connected status, then inspect learned and advertised routes on both sides."],
      ["On-premises DNS", "UDP/TCP 53", "Azure DNS inbound endpoint", "Hybrid DNS", "Forward blob.core.windows.net to the existing Azure resolver",
        "Link privatelink.blob.core.windows.net to the resolver VNet. From the client, resolve the normal account host name through its private alias to 10.20.1.4. Verify the same result on the alternate path."],
      ["On-premises client", "HTTPS 443", 2, "Workload subnet 10.20.1.0/24", "Permit only approved sources to the Blob private IP",
        "Scope the customer firewall rule to the endpoint. If enforcing subnet NSGs, enable private endpoint network policies. Verify a controlled read from the approved network and denial from an unapproved source."],
      [2, "Private Link", 3, "Storage account", "Approve only the Blob subresource",
        "Disable public network access. Confirm an authorized read returns the expected object and an identity without container access receives a denial over the same route."],
    ],
    logs: ["Circuit changes, gateway events and Blob access", "Activity Log and diagnostic settings",
      "Correlate changes with carrier tickets and storage request IDs. Keep authorization keys and signed URLs out of exported records."],
    monitor: ["ARP and BGP availability per peer", "Any peer below 100% for five minutes",
      "Alert network operations even if aggregate traffic continues. Check the carrier path, route count, dropped bits and an authenticated read from each site."],
  },
  update: {
    title: "Survive loss of a peering location",
    change: "Connect a second circuit at a different peering location with independent access links. Use the two-circuit scenario to price the additional circuit. Compare the monitoring allowance separately.",
    reference: ["ExpressRoute resiliency design", "https://learn.microsoft.com/en-us/azure/expressroute/design-architecture-for-resiliency"],
    paths: [
      ["Alternate customer edges", "eBGP · TCP 179", "Second Microsoft edge pair", "Separate carrier path", "Use VLAN 220 and two new peering subnets",
        "Reserve 10.254.0.8/30 and 10.254.0.12/30. Verify both links exchange the approved prefixes and avoid sharing the first site's access fiber or power."],
      [1, "Second connection", "Alternate circuit", "Site redundancy", "Create an independent VNet connection in the same hub",
        "Compare inbound and outbound route preferences. Confirm that either circuit can carry the measured peak alone and that stateful devices tolerate the return path."],
      ["Site health probe", "HTTPS 443", 2, "Failover evidence", "Measure an authenticated read from each path",
        "Compare client timestamps with both sites' BGP events. Verify the response used the private endpoint and that no public fallback occurred."],
    ],
    validate: "In a test window, drain both links at the first site. Target a successful private read within 60 seconds, then 100 consecutive reads without errors. Repeat after restoring and draining the second site.",
    controls: [0, 0, 5, 0],
    basis: "Allow 5 GB monthly for roughly 500,000 additional 10 KB probe and routing events. This comparison changes logging only. Select the two-circuit scenario or edit the circuit count to include the second site. Price carrier services separately.",
  },
  book: {
    security: [
      ["Provisioning rights", "Separate circuit administration, peering changes and VNet connections. Require time-limited access and record the approved provider order.", "Verify a workload operator cannot create an authorization or view the service key."],
      ["Route policy", "Allow only registered customer prefixes on each edge. Block accidental transit between sites and reject unexpected default routes.", "Compare both customer routing tables with the approved prefix set. Check forward and return paths for each subnet."],
      ["Data access", "Require TLS and container-scoped Blob Data Reader permissions for downloads. Grant uploads to a separate identity with only required write actions.", "Read a test object. Confirm that the reader cannot overwrite it and the public endpoint cannot serve it."],
    ],
    audit: [
      ["Circuit administration", "Export Activity Log events for peering, authorization, gateway and connection changes.", "Match actor and time to a change record. Escalate unapproved disconnects or role grants."],
      ["Edge and gateway", "Retain customer router session transitions and snapshots of accepted prefixes alongside gateway route counts.", "Compare both sessions with ARP and BGP availability to distinguish a carrier fault from a filter change."],
      ["Blob access", "Collect Blob read and write diagnostics with request ID, caller identity and status.", "Match failed private reads against DNS responses and role changes. Investigate unexpected successful writes."],
    ],
    governance: [
      ["Connectivity team", "Maintain a register of ASNs, VLANs, prefix ownership and physical path diversity.", "Review every carrier or route change and retain both peer reports."],
      ["Service owner", "Require public storage access to remain disabled and verify approved endpoint connections.", "Review policy exceptions and access assignments monthly with expiry dates."],
      ["Cost owner", "Compare outbound GB and circuit count with retail charges. Track provider invoices and notice periods separately.", "Monthly, reconcile both bills and flag unused provisioned circuits before renewal."],
    ],
    data: "Keep account names, private DNS records, approved prefixes and carrier contacts in the recovery inventory. Protect Blob data with tested recovery copies. ZRS handles zone loss within the region.",
    availability: [
      "One edge link fails while the other remains active.",
      "In a controlled test, withdraw one path at a time while issuing one authenticated read per second. Measure convergence and confirm traffic moves to the surviving peer.",
      "Target recovery within 60 seconds and 100 successful reads afterward. Record peak usage and any dropped traffic before restoring each path.",
    ],
    recovery: [
      "Prepare a separate region with reachable circuits, a gateway, a linked DNS zone and a private endpoint for the recovery storage account. Record recovery objectives and the last replicated version.",
      "Stop writes, verify replica consistency or restore the latest protected copy. Connect the recovery VNet and validate prefixes before switching the client account and DNS.",
      "Check the private address from both sites. Read the last committed version, compare checksums and record elapsed recovery time and any missing writes.",
      "Reconcile writes to the original account, validate both primary paths and move a pilot client back. Resume normal routing after confirming private resolution and data consistency.",
    ],
    extra: "Budget the second region, data replication, backup retrieval, DNS, recovery tests and independent provider links separately.",
    scenario: { name: "Compare two circuits at separate sites", index: 0, value: 2,
      rationale: "Add a second Standard 1 Gbps metered circuit in the same billing zone. Keep total read and write volumes and one shared gateway. Carrier costs must be added to the Azure comparison." },
  },
  controlSources: [1, 3],
}];
