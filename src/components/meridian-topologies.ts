import type { ServiceKind } from "./meridian-service-icon";
import type { ScenarioId } from "@/lib/meridian-workflow";

export type Service = {
  id: string;
  kind: ServiceKind;
  label: string;
  caption: string;
  role: string;
  cost: string;
  wide: [number, number];
  narrow: [number, number];
};

type Connection = {
  from: string;
  to: string;
  wide: string;
  narrow: string;
  color: string;
};

export type Topology = {
  summary: string;
  mobileRows: number;
  nodes: Service[];
  connections: Connection[];
};

// The desktop canvas is 800 × 400. Mobile uses two columns and 180 units per row.
// The same endpoints drive the diagram, highlights and accessible connection list.
function link(from: string, to: string, wide: string, narrow: string, color = "#72dcff"): Connection {
  return { from, to, wide, narrow, color };
}
const purple = "#c3a7ff", mint = "#6cebd3", amber = "#ffca75";

export const topologies: Record<ScenarioId, Topology> = {
  expressroute: {
    summary: "Traffic can reach the hub over either private circuit. Each circuit has its own redundant peering connections.",
    mobileRows: 4,
    nodes: [
      { id: "site", kind: "site", label: "On-premises", caption: "Edge routers", wide: [100, 200], narrow: [200, 90],
        role: "Customer routers advertise local prefixes over private peering. Both paths need a return route.",
        cost: "Get separate quotes for routers, local access and cross-connects." },
      { id: "a", kind: "circuit", label: "Circuit A", caption: "Peering site A", wide: [300, 92], narrow: [100, 270],
        role: "The first carrier path connects the customer edge to Microsoft at the first peering location.",
        cost: "Price the circuit tier, bandwidth and data plan. Add the provider’s access fee separately." },
      { id: "b", kind: "circuit", label: "Circuit B", caption: "Peering site B", wide: [300, 308], narrow: [300, 270],
        role: "A second peering location gives traffic another route if the first site fails. Confirm the carriers use diverse physical paths.",
        cost: "Include a second circuit and provider quote. Check that it can carry the failover load." },
      { id: "gateway", kind: "gateway", label: "ER gateway", caption: "Gateway subnet", wide: [500, 200], narrow: [200, 450],
        role: "The ExpressRoute virtual network gateway connects both circuits to the hub. Its connections exchange routes with the private peerings.",
        cost: "Match gateway SKU, hours and capacity. Two circuits can share this gateway." },
      { id: "hub", kind: "vnet", label: "Hub VNet", caption: "East US", wide: [700, 200], narrow: [200, 630],
        role: "The hub routes traffic to private workloads. Check routes, firewall policy and the return path before failover testing.",
        cost: "Add any peering, security appliances and traffic processing used by the design." },
    ],
    connections: [
      link("site", "a", "M100 128 V110 Q100 92 118 92 H212", "M200 160 V170 Q200 180 190 180 H110 Q100 180 100 190 V195", mint),
      link("site", "b", "M100 272 V290 Q100 308 118 308 H212", "M200 160 V170 Q200 180 210 180 H290 Q300 180 300 190 V195", purple),
      link("a", "gateway", "M382 92 H482 Q500 92 500 110 V122", "M100 340 C100 360 173 350 173 375", mint),
      link("b", "gateway", "M382 308 H482 Q500 308 500 290 V278", "M300 340 C300 360 227 350 227 375", purple),
      link("gateway", "hub", "M582 200 H612", "M200 520 V555"),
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
      { id: "profiles", kind: "files", label: "Azure Files", caption: "FSLogix · 2,000 GB", wide: [680, 308], narrow: [300, 450],
        role: "Each host mounts the user’s FSLogix profile from a private SMB share. Check permissions and profile performance.",
        cost: "Review 2,000 GB of profiles, redundancy, transactions and backup." },
      { id: "logs", kind: "logs", label: "Log Analytics", caption: "AVD Insights", wide: [400, 308], narrow: [100, 450],
        role: "Session host telemetry helps operators investigate connection delays, performance and failed sign-ins.",
        cost: "Estimate log ingestion and any additional retention." },
    ],
    connections: [
      link("users", "identity", "M120 164 V230", "M184 90 H210", purple),
      link("users", "broker", "M202 92 H312", "M100 160 V195"),
      link("hosts", "broker", "M598 92 H488", "M216 270 H190"),
      link("hosts", "profiles", "M680 164 V230", "M300 340 V375", mint),
      link("hosts", "logs", "M620 164 C575 224 400 172 400 230", "M260 340 Q260 360 240 360 H115 Q100 360 100 375", amber),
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
      { id: "state", kind: "cosmos", label: "Cosmos DB", caption: "Durable state", wide: [700, 92], narrow: [100, 270],
        role: "Keep the record and pending event in one logical partition. Retry unfinished sends safely using the event ID.",
        cost: "Match the capacity mode, request units, storage and number of regions." },
      { id: "events", kind: "events", label: "Event Hubs", caption: "Publish events", wide: [680, 308], narrow: [300, 450],
        role: "The function sends events to the stream. Consumers can use the event ID to discard duplicates.",
        cost: "Estimate events per call, peak throughput and retention." },
      { id: "storage", kind: "blob", label: "Blob Storage", caption: "Host storage", wide: [400, 308], narrow: [100, 450],
        role: "The Functions runtime uses a storage account for host data and coordination.",
        cost: "Include stored capacity, operations and redundancy." },
      { id: "logs", kind: "logs", label: "Log Analytics", caption: "Diagnostics", wide: [120, 308], narrow: [200, 630],
        role: "Send request metrics and traces to the monitoring workspace. Exclude secrets and sensitive payloads.",
        cost: "Allow for ingestion, sampling and log retention." },
    ],
    connections: [
      link("client", "api", "M182 92 H212", "M184 90 H210"),
      link("api", "function", "M382 92 H412", "M300 160 V195"),
      link("function", "state", "M582 92 H612", "M216 270 H190", mint),
      link("function", "events", "M554 164 C554 200 680 184 680 230", "M300 340 V375", purple),
      link("function", "storage", "M500 164 C500 200 400 190 400 230", "M260 340 Q260 360 240 360 H115 Q100 360 100 375", mint),
      link("function", "logs", "M446 164 Q446 190 420 190 H146 Q120 190 120 230", "M384 270 Q392 270 392 278 V522 Q392 540 374 540 H220 Q200 540 200 555", amber),
    ],
  },
};
