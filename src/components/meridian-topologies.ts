import type { ServiceKind } from "./meridian-service-icon";
import type { ScenarioId } from "@/lib/meridian-workflow";

export type ServiceInfo = {
  id: string;
  kind: ServiceKind;
  action?: { href: string; text: string };
  label: string;
  caption: string;
  role: string;
  cost: string;
};

export type Service = ServiceInfo & {
  // Use a shared position with letter suffixes for branches of the same path.
  marker?: string;
  wide: [number, number];
  narrow: [number, number];
};

export type Connection = {
  from: string;
  to: string;
  wide: string;
  narrow: string;
  color: string;
  role: string;
  cost: string;
};

export type Topology = {
  summary: string;
  supporting?: ServiceInfo[];
  failover?: { summary: string; routes: string[] };
  mobileRows: number;
  nodes: Service[];
  connections: Connection[];
};

// The selected costing step is independent of the traffic path.
export function trafficMarker(node: Service, index: number): string {
  return node.marker ?? String(index + 1);
}

// The desktop canvas is 800 × 400. Mobile uses two columns and 180 units per row.
// The same endpoints drive the diagram, highlights and accessible connection list.
function link(from: string, to: string, wide: string, narrow: string, role: string, cost: string, color = "#72dcff"): Connection {
  return { from, to, wide, narrow, color, role, cost };
}
const purple = "#c3a7ff", mint = "#6cebd3", amber = "#ffca75";

export const topologies: Record<ScenarioId, Topology> = {
  expressroute: {
    summary: "From 1, take either circuit (2A or 2B) to the shared gateway (3) and the hub (4). Each circuit has redundant peering connections.",
    mobileRows: 4,
    nodes: [
      { id: "site", kind: "site", label: "On-premises", caption: "Edge routers", wide: [100, 200], narrow: [200, 90],
        role: "Customer routers advertise local prefixes over private peering. Both paths need a return route.",
        cost: "Get separate quotes for routers, local access and cross-connects." },
      { id: "a", marker: "2A", kind: "circuit", label: "Circuit A", caption: "Peering site A", wide: [300, 92], narrow: [100, 270],
        role: "The first carrier path connects the customer edge to Microsoft at the first peering location.",
        cost: "Price the circuit tier, bandwidth and data plan. Add the provider’s access fee separately." },
      { id: "b", marker: "2B", kind: "circuit", label: "Circuit B", caption: "Peering site B", wide: [300, 308], narrow: [300, 270],
        role: "A second peering location gives traffic another route if the first site fails. Confirm the carriers use diverse physical paths.",
        cost: "Include a second circuit and provider quote. Check that it can carry the failover load." },
      { id: "gateway", marker: "3", kind: "gateway", label: "ER gateway", caption: "Gateway subnet", wide: [500, 200], narrow: [200, 450],
        role: "The ExpressRoute virtual network gateway connects both circuits to the hub. Its connections exchange routes with the private peerings.",
        cost: "Match gateway SKU, hours and capacity. Two circuits can share this gateway." },
      { id: "hub", marker: "4", kind: "vnet", label: "Hub VNet", caption: "East US", wide: [700, 200], narrow: [200, 630],
        role: "The hub routes traffic to private workloads. Check routes, firewall policy and the return path before failover testing.",
        cost: "Add any peering, security appliances and traffic processing used by the design." },
    ],
    connections: [
      link("site", "a", "M100 128 V110 Q100 92 118 92 H212", "M200 160 V170 Q200 180 190 180 H110 Q100 180 100 190 V195",
        "Your edge router sends traffic to Azure through the first peering site.",
        "Ask the provider for local access and cross-connect fees at site A.", mint),
      link("site", "b", "M100 272 V290 Q100 308 118 308 H212", "M200 160 V170 Q200 180 210 180 H290 Q300 180 300 190 V195",
        "The second peering site gives your network another path if site A fails.",
        "Get a separate quote for site B at the bandwidth needed during failover.", purple),
      link("a", "gateway", "M382 92 H482 Q500 92 500 110 V122", "M100 340 C100 360 173 350 173 375",
        "Circuit A carries traffic over private peering to the Azure gateway.",
        "Check site A’s billing zone, circuit speed and data plan. Include outbound data if metered.", mint),
      link("b", "gateway", "M382 308 H482 Q500 308 500 290 V278", "M300 340 C300 360 227 350 227 375",
        "Circuit B reaches the same gateway through a different peering site.",
        "Price circuit B in its own billing zone. Count the shared gateway only once.", purple),
      link("gateway", "hub", "M582 200 H612", "M200 520 V555",
        "The gateway forwards traffic into the hub for routing to private workloads.",
        "Check gateway hours and capacity. Include any firewall processing or peering along the route."),
    ],
  },
  avd: {
    summary: "Users sign in with Microsoft Entra ID. Clients and session hosts both connect outbound to the AVD gateway.",
    mobileRows: 3,
    nodes: [
      { id: "users", kind: "users", label: "Desktop users", caption: "AVD client", wide: [120, 92], narrow: [100, 90],
        role: "Users sign in and choose an assigned desktop. The client opens an outbound session to the gateway.",
        cost: "Check licence eligibility and concurrent users before sizing the pool." },
      { id: "identity", kind: "entra", label: "Microsoft Entra ID", caption: "Sign-in and MFA", wide: [120, 308], narrow: [300, 90],
        role: "Microsoft Entra ID authenticates users. Apply Conditional Access and multifactor authentication for the workload.",
        cost: "Check existing user entitlements before adding identity licences." },
      { id: "broker", kind: "broker", label: "AVD gateway", caption: "Brokered session", wide: [400, 92], narrow: [100, 270],
        role: "The broker selects a host. The gateway relays the session between outbound client and host connections.",
        cost: "Review user access rights separately from VM runtime and network transfer." },
      { id: "hosts", kind: "hosts", label: "Session hosts", caption: "20 VMs", wide: [680, 92], narrow: [300, 270],
        role: "The selected VM starts the desktop, attaches the profile and sends diagnostics. Hosts initiate reverse connections to AVD.",
        cost: "Enter 20 hosts, their size and scheduled hours. Price persistent disks separately." },
      { id: "profiles", marker: "5A", kind: "files", label: "Azure Files", caption: "FSLogix · 2,000 GB", wide: [680, 308], narrow: [300, 450],
        role: "Each host mounts the user’s FSLogix profile from a private SMB share. Check permissions and profile performance.",
        cost: "Review 2,000 GB of profiles, redundancy, transactions and backup." },
      { id: "logs", marker: "5B", kind: "logs", label: "Log Analytics", caption: "AVD Insights", wide: [400, 308], narrow: [100, 450],
        role: "Session host telemetry helps operators investigate connection delays, performance and failed sign-ins.",
        cost: "Estimate log ingestion and any additional retention." },
    ],
    connections: [
      link("users", "identity", "M120 164 V230", "M184 90 H210",
        "The desktop client asks Microsoft Entra ID to verify the user’s identity.",
        "Check which users already have licences for the sign-in policies you require.", purple),
      link("users", "broker", "M202 92 H312", "M100 160 V195",
        "After sign-in, the client connects to the gateway to open the selected desktop.",
        "Check each user’s desktop access rights before adding any per-user fees."),
      link("hosts", "broker", "M598 92 H488", "M216 270 H190",
        "The selected host opens an outbound connection to the gateway to join the user’s session.",
        "Use concurrent sessions and the host schedule to estimate VM hours. Check outbound data transfer."),
      link("hosts", "profiles", "M680 164 V230", "M300 340 V375",
        "At sign-in, the host opens the user’s FSLogix profile on Azure Files.",
        "Check profile size per user and peak read and write activity when many users sign in.", mint),
      link("hosts", "logs", "M620 164 C575 224 400 172 400 230", "M260 340 Q260 360 240 360 H115 Q100 360 100 375",
        "Hosts send session and performance data to Log Analytics for troubleshooting.",
        "Estimate daily log volume across all running hosts and check retention charges.", amber),
    ],
  },
  "serverless-api": {
    summary: "API Management routes calls to Functions. A successful Cosmos DB write precedes event publication. Storage and logs support the runtime.",
    mobileRows: 4,
    nodes: [
      { id: "client", kind: "client", label: "API clients", caption: "5M calls/month", wide: [100, 92], narrow: [100, 90],
        role: "Clients send HTTPS requests to the published API. Bursts and retries affect capacity.",
        cost: "Start with five million monthly calls and check peak requests per second." },
      { id: "api", kind: "api", label: "API Management", caption: "HTTPS gateway", wide: [300, 92], narrow: [300, 90],
        role: "The gateway validates tokens and applies rate limits before passing requests to the function.",
        cost: "Match the API Management tier and request volume. Count retries." },
      { id: "function", kind: "functions", label: "Azure Functions", caption: "Process request", wide: [500, 92], narrow: [300, 270],
        role: "A function writes the business record and pending event together. It publishes the event after the write succeeds.",
        cost: "Check executions, memory, duration and any applicable grants." },
      { id: "state", marker: "4A", kind: "cosmos", label: "Cosmos DB", caption: "Durable state", wide: [700, 92], narrow: [100, 270],
        role: "Keep the record and pending event in one logical partition. Retry unfinished sends safely using the event ID.",
        cost: "Match the capacity mode, request units, storage and number of regions." },
      { id: "events", marker: "4B", kind: "events", label: "Event Hubs", caption: "Publish events", wide: [680, 308], narrow: [300, 450],
        role: "The function sends events to the stream. Consumers can use the event ID to discard duplicates.",
        cost: "Estimate events per call, peak throughput and retention." },
      { id: "storage", marker: "4C", kind: "blob", label: "Blob Storage", caption: "Host storage", wide: [400, 308], narrow: [100, 450],
        role: "The Functions runtime uses a storage account for host data and coordination.",
        cost: "Include stored capacity, operations and redundancy." },
      { id: "logs", marker: "4D", kind: "logs", label: "Log Analytics", caption: "Diagnostics", wide: [120, 308], narrow: [200, 630],
        role: "Send request metrics and traces to the monitoring workspace. Exclude secrets and sensitive payloads.",
        cost: "Allow for ingestion, sampling and log retention." },
    ],
    connections: [
      link("client", "api", "M182 92 H212", "M184 90 H210",
        "Clients send HTTPS requests to API Management for validation and rate limiting.",
        "Count monthly requests including retries. Check that the gateway tier can handle peak traffic."),
      link("api", "function", "M382 92 H412", "M300 160 V195",
        "The gateway forwards accepted requests to the function for processing.",
        "Count executions including retries. Check average runtime and memory per execution."),
      link("function", "state", "M582 92 H612", "M216 270 H190",
        "The function saves the record and its pending event together in Cosmos DB.",
        "Measure request units for both writes and check how much data you retain.", mint),
      link("function", "events", "M554 164 C554 200 680 184 680 230", "M300 340 V375",
        "After the database write succeeds, the function publishes the event to Event Hubs.",
        "Check events per request, message size and peak events per second to size throughput.", purple),
      link("function", "storage", "M500 164 C500 200 400 190 400 230", "M260 340 Q260 360 240 360 H115 Q100 360 100 375",
        "The Functions runtime reads and writes blobs to coordinate running instances.",
        "Estimate stored data and monthly read and write operations for the host storage account.", mint),
      link("function", "logs", "M446 164 Q446 190 420 190 H146 Q120 190 120 230", "M384 270 Q392 270 392 278 V522 Q392 540 374 540 H220 Q200 540 200 555",
        "The function sends traces and errors to Log Analytics so you can investigate failures.",
        "Estimate daily data volume after sampling and choose how long to keep the logs.", amber),
    ],
  },
  "aks-prod": {
    summary: "Application pods handle requests and use Redis and persistent disks. A separate system pool provides cluster services such as DNS.",
    mobileRows: 3,
    nodes: [
      { id: "client", kind: "client", label: "Service client", caption: "West Europe app", wide: [120, 92], narrow: [100, 90],
        role: "Clients call the service in West Europe. The application checks each caller’s permissions.",
        cost: "The draft includes 2,000 GB of internet egress. Price any ingress gateway separately." },
      { id: "app", kind: "kubernetes", label: "Application pool", caption: "6 × D8s v5", wide: [400, 92], narrow: [100, 270],
        role: "Six application nodes run the workload. Check that pods can move to healthy nodes during an upgrade.",
        cost: "Price six D8s v5 nodes with a P20 OS disk each. Allow separately for extra nodes during upgrades." },
      { id: "redis", marker: "3A", kind: "redis", label: "Managed Redis", caption: "B10 · HA", wide: [680, 92], narrow: [300, 270],
        role: "The application reads shared state from a highly available cache. Limit access to the service identity.",
        cost: "Select the Balanced B10 tier with high availability. Check whether the rate covers a node or a pair." },
      { id: "disk", marker: "3B", kind: "disk", label: "Persistent disks", caption: "4 × P30 SSD", wide: [400, 308], narrow: [100, 450],
        role: "Stateful pods mount persistent volumes so data survives a pod restart.",
        cost: "Count four P30 data disks separately from node OS disks. Add backup if required." },
      { id: "system", marker: "3C", kind: "kubernetes", label: "System pool", caption: "3 × D4s v5", wide: [680, 308], narrow: [300, 450],
        role: "Three system nodes run essential cluster services such as CoreDNS independently of the application pool.",
        cost: "Include three D4s v5 nodes, their P20 OS disks and one AKS Standard cluster fee." },
    ],
    connections: [
      link("client", "app", "M202 92 H312", "M100 160 V195",
        "The service routes each request to a healthy application pod for authorization.",
        "Check outbound response sizes against the 2,000 GB estimate. Add any load balancer charges separately."),
      link("app", "redis", "M482 92 H592", "M184 270 H210",
        "The pod looks up shared state in Redis using its service permissions.",
        "Check peak lookups per second and the size of frequently used data against B10 capacity.", mint),
      link("app", "disk", "M400 164 V230", "M100 340 V375",
        "A stateful pod reads and writes data on its mounted volume.",
        "Check each volume’s storage and peak read and write rates before choosing the disk size.", purple),
      link("app", "system", "M460 164 C460 200 680 190 680 230", "M150 340 Q150 360 170 360 H285 Q300 360 300 375",
        "Application pods ask the cluster DNS service to resolve internal service names.",
        "Check system node capacity at peak demand. Count the system pool once across all applications.", amber),
    ],
  },
  "ai-rag": {
    summary: "The app retrieves permitted documents in Canada Central. Only passages approved for processing in East US go to the T4 model.",
    mobileRows: 3,
    nodes: [
      { id: "client", kind: "client", label: "Employee", caption: "Ask a question", wide: [120, 92], narrow: [100, 90],
        role: "An employee submits a question. The app uses the employee’s identity to limit which documents it can retrieve.",
        cost: "Check expected answer sizes against the draft’s 200 GB of internet egress." },
      { id: "retrieval", kind: "hosts", label: "Orchestration", caption: "3 × D4s v5", wide: [400, 92], narrow: [300, 90],
        role: "Three VMs in Canada Central select authorized passages and assemble the prompt for inference.",
        cost: "Check the three D4s v5 VM schedules. Price any separate search or indexing service you add." },
      { id: "private", kind: "private", label: "Private endpoints", caption: "2 endpoints", wide: [400, 308], narrow: [100, 270],
        role: "A private endpoint gives the app a private address for storage access. Verify the target and DNS for each endpoint.",
        cost: "The draft includes two endpoints. Check endpoint hours and add applicable data processing charges." },
      { id: "documents", kind: "blob", label: "Blob Storage", caption: "4 TB · Hot LRS", wide: [680, 308], narrow: [100, 450],
        role: "Source documents stay in Canada Central. The app reads only the content the employee may access.",
        cost: "Use 4,000 GB of locally redundant Hot storage. Check read and write transaction costs." },
      { id: "gpu", kind: "gpu", label: "T4 inference", caption: "East US · 1 GPU VM", wide: [680, 92], narrow: [300, 270],
        role: "The T4 VM runs the model in East US and returns a draft answer to the Canadian application.",
        cost: "Price one NC4as T4 v3 VM in East US in CAD. Check GPU availability and hours of use." },
    ],
    connections: [
      link("client", "retrieval", "M202 92 H312", "M184 90 H210",
        "The employee sends a question to the Canadian app, which checks document permissions.",
        "Use peak concurrent questions to size the application VMs. Add any API gateway separately."),
      link("retrieval", "private", "M400 164 V230", "M260 160 Q260 180 240 180 H115 Q100 180 100 195",
        "The app resolves the storage name to a private IP address before opening the connection.",
        "Check how many private endpoints are needed and whether the design adds private DNS charges.", mint),
      link("private", "documents", "M482 308 H592", "M100 340 V375",
        "The storage request reaches the blob service through Private Link. Storage checks access before returning data.",
        "Estimate the number of blob reads and the volume of data returned through the endpoint.", mint),
      link("retrieval", "gpu", "M482 92 H592", "M300 160 V195",
        "The app sends the question and approved excerpts to East US. Block the request if policy prohibits this transfer.",
        "Check inter-region traffic in both directions separately from the 200 GB of internet egress.", purple),
    ],
  },
  "canada-dr": {
    summary: "Canada Central serves requests and replicates SQL changes to Canada East. Dashed arrows show the standby path.",
    failover: {
      summary: "Canada Central is offline. After SQL promotion and health checks, clients use Canada East. Dashed paths are inactive. Verify recovery time and data loss before failback.",
      routes: ["client-standby", "standby-secondary"],
    },
    mobileRows: 3,
    nodes: [
      { id: "client", kind: "client", label: "App client", caption: "Active region", wide: [120, 200], narrow: [200, 90],
        role: "Clients normally reach Canada Central. Redirect them only after the recovery database and standby app are ready.",
        cost: "Price any routing service, gateway and health probes separately from the regional resources." },
      { id: "primary", marker: "2A", kind: "hosts", label: "Primary app", caption: "Canada Central · 4 VMs", wide: [400, 92], narrow: [100, 270],
        role: "Four servers authorize requests and write to Azure SQL in Canada Central.",
        cost: "Check the one-year reservation for four D8s v5 VMs and one P30 disk per VM." },
      { id: "database", marker: "3A", kind: "sql", label: "Primary SQL", caption: "4 vCores", wide: [680, 92], narrow: [100, 450],
        role: "The primary database commits transactions locally and sends changes asynchronously to Canada East.",
        cost: "Price four General Purpose vCores in Canada Central. Add database storage and backup charges separately." },
      { id: "secondary", marker: "3B", kind: "sql", label: "Secondary SQL", caption: "2 vCores", wide: [680, 308], narrow: [300, 450],
        role: "The Canada East replica applies changes. Check replication lag and promote it before accepting writes.",
        cost: "Price two General Purpose vCores in Canada East. Allow separately for any scale-up during recovery." },
      { id: "standby", marker: "2B", kind: "hosts", label: "Standby app", caption: "Canada East · 2 VMs", wide: [400, 308], narrow: [300, 270],
        role: "Two warm servers wait in Canada East. Test that they can handle the recovery load before redirecting clients.",
        cost: "Include two pay-as-you-go D4s v5 VMs. Add any extra capacity and recovery drill costs separately." },
    ],
    connections: [
      link("client", "primary", "M202 172 H235 Q257 172 257 150 V114 Q257 92 279 92 H312", "M160 160 V168 Q160 180 148 180 H112 Q100 180 100 192 V195",
        "During normal operation, requests go to the active application in Canada Central.",
        "Check normal traffic volume and add any client-facing network or gateway charges."),
      link("primary", "database", "M482 92 H592", "M100 340 V375",
        "The application uses its SQL permissions to commit an authorized change in Canada Central.",
        "Check peak transaction load and connection counts against the four-vCore primary."),
      link("database", "secondary", "M680 164 V230", "M184 450 H210",
        "SQL changes flow asynchronously to Canada East. Measure replication lag against the 15-minute data loss target.",
        "Verify the draft’s 1,000 GB of billable inter-region traffic. Exclude transfers already covered by a service.", mint),
      link("client", "standby", "M202 228 H235 Q257 228 257 250 V286 Q257 308 279 308 H312", "M240 160 V168 Q240 180 252 180 H288 Q300 180 300 192 V195",
        "On failover, redirect clients to Canada East after checking database promotion and application health.",
        "Budget separately for routing changes, recovery drills and extra outbound traffic during failover.", purple),
      link("standby", "secondary", "M482 308 H592", "M300 340 V375",
        "After promotion, the standby application connects to the new writable database in Canada East.",
        "Load-test the two-vCore database and estimate how long any extra capacity would be needed.", purple),
    ],
  },
};
