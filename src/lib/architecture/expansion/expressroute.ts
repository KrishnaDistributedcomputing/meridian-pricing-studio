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
    purpose: "Trace a private Blob request from the corporate network to Azure. Compare link and peering site failures with a regional outage, then rehearse secondary routing and Azure Site Recovery.",
    source: "https://learn.microsoft.com/en-us/azure/expressroute/expressroute-routing",
    waf: "Test one link, one peering location and one Azure region separately. Record the last good read, route convergence, first sustained recovery and age of the recovered data. Repeat at peak load with the busiest path down.",
    caf: "Keep circuit authorizations, gateway connections, IP allocations and private DNS in the connectivity subscription. Assign VM recovery to the workload team and write approval to the data owner. Record who can declare or end a regional incident.",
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
    security: "ExpressRoute private peering does not encrypt the payload by default. Require HTTPS and Microsoft Entra authorization in both regions. Limit advertised prefixes, restrict endpoint access and deny public storage traffic even during recovery.",
    storage: "The starting workload holds 1,000 GB of Hot ZRS blobs in one region. The enterprise design copies eligible block blobs asynchronously to a second account. Enable versioning on both accounts and the source change feed. Include existing objects in the replication rule and retain independent backups.",
    ha: "Keep both links on each circuit active. If one fails, its peer must carry peak demand. Losing a peering location requires a second circuit with independent last-mile paths, routers and power. Verify the same private endpoint and return path after routing converges.",
    dr: "Both circuit options in the quote share one gateway region. The enterprise design connects both circuits to each of two regional gateways. Azure Site Recovery protects the app VMs. A separate Blob recovery procedure and an approved application cutover restore service in the secondary region.",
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
        "Link privatelink.blob.core.windows.net to the resolver VNet. Query 10.20.2.4 for the primary account name and expect 10.20.1.4. In the enterprise design, repeat through 10.30.2.4 and verify the secondary account resolves to 10.30.1.4."],
      ["On-premises client", "HTTPS 443", 2, "Endpoint subnet 10.20.1.0/24", "Permit only approved sources to the Blob private IP",
        "Scope the customer firewall rule to the endpoint. If enforcing subnet NSGs, enable private endpoint network policies. Verify a controlled read from the approved network and denial from an unapproved source."],
      [2, "Private Link", 3, "Storage account", "Approve only the Blob subresource",
        "Disable public network access. Confirm an authorized read returns the expected object and an identity without container access receives a denial over the same route."],
    ],
    logs: ["Circuit changes, gateway events and Blob access", "Activity Log, resource diagnostics and router logs",
      "Use UTC to correlate the carrier ticket, peer transitions, DNS answer, request ID and first successful read. Retain evidence outside the affected region. Exclude service keys and signed URLs."],
    monitor: ["ARP and BGP availability per peer", "Any peer below 100% for five minutes",
      "Page network operations on a peer failure or failed private probe. Check per-peer ARP and BGP, dropped bits and gateway route counts. If routes are healthy, verify DNS, endpoint approval, HTTPS and identity before switching regions."],
  },
  update: {
    title: "Survive loss of a peering location",
    change: "Connect a second circuit at a different peering location. Keep the primary Azure region serving requests through the surviving circuit. For regional recovery, the enterprise design also connects both circuits to a separately funded secondary hub.",
    reference: ["ExpressRoute resiliency design", "https://learn.microsoft.com/en-us/azure/expressroute/design-architecture-for-resiliency"],
    paths: [
      ["Alternate customer edges", "eBGP · TCP 179", "Second Microsoft edge pair", "Separate carrier path", "Use VLAN 220 and two new peering subnets",
        "Peer 10.254.0.9 with 10.254.0.10 and 10.254.0.13 with 10.254.0.14 on separate /30 networks. Advertise 10.10.0.0/16 on both. Check that access fiber and power are independent of site 1."],
      [1, "Second connection", "Alternate circuit", "Site redundancy", "Create an independent VNet connection in the same hub",
        "For equal prefixes, prefer circuit 1 with higher local preference on customer routers and higher connection weight on each Azure gateway. Verify that a more specific route cannot divert return traffic around a stateful firewall."],
      ["Site health probe", "HTTPS 443", 2, "Failover evidence", "Measure an authenticated read from each path",
        "Compare client timestamps with both sites’ BGP events. Verify that site 2 still reaches 10.20.1.4 and that the response returns over the surviving circuit. Keep the primary account and application active."],
    ],
    validate: "With two circuits in an approved test window, drain both links at site 1. Aim for a private read within 60 seconds and 100 consecutive successful reads. Restore site 1 and verify both peers before testing site 2. These are drill targets.",
    controls: [0, 0, 5, 0],
    basis: "Allow 5 GB monthly for roughly 500,000 additional 10 KB probe and routing events. This comparison changes logging only. Select the two-circuit scenario or edit the circuit count to include the second site. Price carrier services separately.",
  },
  book: {
    security: [
      ["Provisioning rights", "Separate circuit administration, peering changes, VNet connections and recovery approvals. Require time-limited elevation.", "Verify an app operator cannot issue circuit authorizations, read service keys or promote the recovery writer."],
      ["Route policy", "Advertise only registered customer networks. Filter unexpected defaults and more specific routes on both edges. Restrict TCP 179 to the assigned peers.", "Compare accepted prefixes with the approved list. Check both directions through stateful firewalls after a route change."],
      ["Data access", "Use TLS, container-scoped Storage Blob Data Reader and a separate writer identity. Keep the recovery replica read-only to the app.", "Test a permitted read, a denied overwrite and a blocked public request. Recheck these controls in the recovery account."],
    ],
    audit: [
      ["Change control", "Export Activity Log records for peering, connection, DNS and role changes. Save Site Recovery job IDs and the approved recovery point.", "Match actor, scope and time to the incident record. Escalate unapproved route or write grants."],
      ["Edge and gateway", "Save peer transitions, accepted prefixes and next hops alongside gateway route counts and dropped traffic.", "Compare ARP, BGP and the authenticated read timeline. Established peers with no usable routes warrant a filter and propagation check."],
      ["Blob access", "Collect Blob read, write and delete events in both accounts. Record caller identity, status and client request ID.", "Match successful writes to the active writer and container. Investigate writes to the former primary after the cutover time."],
    ],
    governance: [
      ["Connectivity team", "Maintain a register of ASNs, VLANs, prefix ownership and physical path diversity.", "Review every carrier or route change and retain both peer reports."],
      ["Service owner", "Keep public storage access disabled. Agree on maximum service interruption and acceptable data loss with the data owner.", "After each drill, sign off the actual recovery time, missing writes and outstanding corrective actions."],
      ["Cost owner", "Compare outbound GB and circuit count with retail charges. Track provider invoices and notice periods separately.", "Monthly, reconcile both bills and flag unused provisioned circuits before renewal."],
    ],
    data: "Keep a recovery manifest outside the primary region with object names, application checkpoints and checksums. Destination Blob version IDs differ from source IDs. Test backup restore separately because replication can propagate deletions.",
    availability: [
      "One link fails, then a separate test isolates a peering site.",
      "Issue one authenticated read per second. Withdraw one link and verify its peer takes the load. Restore both links. Only with a proven second circuit, isolate the first site and verify routing in both directions.",
      "Aim for a private read within 60 seconds followed by 100 good reads. Record drops and utilization. Abort if the surviving path saturates or clients use a public address.",
    ],
    recovery: [
      "Connect both circuits to each regional hub before an outage. Verify both resolvers, the secondary private endpoint and the recovery spoke. Rehearse Site Recovery on an isolated network and clean up the test.",
      "After declaring regional failure, fence primary writers. Select a VM recovery point consistent with the verified Blob checkpoint. Recover app VMs into the secondary spoke and start with reads only. Stop if the data gap exceeds approval.",
      "Verify private resolution, object checksums and application health. The replication destination rejects writes. Seed a separate writable container from verified copies, authorize one writer and cut over only after approval. Record downtime and missing writes.",
      "Commit the validated VM failover and reprotect toward the restored region. Reconcile secondary writes, fence them and verify a final sync. Fail back, test a pilot transaction and restore forward protection before closing the incident.",
    ],
    extra: "The two-circuit quote still uses one gateway and one Blob account. Budget the second hub, gateway, DNS, endpoints, peering, app VMs, Site Recovery, replica disks, storage, transfer, backup and drills separately.",
    scenario: { name: "Compare two circuits at separate sites", index: 0, value: 2,
      rationale: "Add a second Standard 1 Gbps metered circuit in the same billing zone. Keep total read and write volumes and one shared gateway. Carrier costs must be added to the Azure comparison." },
  },
  controlSources: [1, 3],
}];
