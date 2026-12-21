import { modelDrafts } from "../cost-models/catalog";
import type { CostModel } from "../cost-models/types";
import { designBudget } from "./catalog";
import { trafficRoutes, type TrafficRoute } from "./routes";
import { AREAS, PILLARS, type Component, type Design } from "./types";

type Budget = ReturnType<typeof designBudget>;
type Meter = [role: string, monthly: number, basis: string];
type Part = [label: string, icon: Component[1], parent: number, pillar: Component[5], area: Component[6], ...meters: Meter[]];
type Scope = Pick<Design, "owner" | "environment" | "waf" | "caf" | "lever" | "source"> & {
  category: Budget["category"];
  parts: Part[];
  reverse?: number[];
  route: TrafficRoute;
};

// USD starting prices from the 20 December 2026 retail check. A scoped model
// can have different quantities and rates from the template that supplies its roles.
const scopes: Record<string, Scope> = {
  "file-services": {
    category: "infrastructure", owner: "Windows platform", environment: "production",
    source: "https://learn.microsoft.com/en-us/azure/architecture/reference-architectures/identity/adds-extend-domain",
    waf: "Disconnect one domain controller in a lab. Test new SMB sessions, DNS lookup and access to a restricted folder from each department.",
    caf: "Require a share owner to approve migrated permissions and the file recovery procedure before retiring the original server.",
    lever: "Compare occupied capacity, peak IOPS and churn by share. Check Windows Hybrid Benefit eligibility before committing to a server count.",
    parts: [
      ["Domain controllers", "vm", -1, "RE", "Ready", ["Domain controllers", 125.92, "2 D2s v5 Windows VMs · Hybrid Benefit · 1-year reservation · 2 P10 disks"]],
      ["SMB file servers", "vm", 0, "PE", "Adopt", ["File servers", 787.4, "2 D4s v5 Windows VMs · Hybrid Benefit · 1-year reservation · 4 E40 disks"]],
      ["Azure Bastion", "network", 1, "SE", "Secure", ["Azure Bastion Standard", 211.7, "1 Standard gateway × 730 hours"]],
      ["Defender for Servers", "monitor", 1, "SE", "Secure", ["Defender for Servers P2 (11 servers)", 58.4, "Plan 2 · 2 file servers and 2 domain controllers × 730 hours"]],
      ["Log Analytics", "monitor", 1, "OE", "Manage", ["Log Analytics ingestion (100 GB)", 218.50, "100 GB ingested"]],
    ],
    // File servers depend on domain services. Bastion initiates administration.
    reverse: [1, 2],
    route: {
      source: "Domain-joined workstation",
      steps: [
        { node: 0, boundary: "Directory services", action: "Resolve the file server name and request a Kerberos service ticket for the share." },
        { node: 1, via: "source", boundary: "Department share", action: "The workstation presents the ticket to the SMB server, which checks share and NTFS permissions." },
      ],
    },
  },
  "redis-cache": {
    category: "data", owner: "Caching platform", environment: "shared",
    source: "https://learn.microsoft.com/en-us/azure/redis/architecture",
    waf: "Exercise a primary transition in a test cache. Measure client reconnect time and the extra reads sent to the source database.",
    caf: "Separate production and development access groups. Assign key expiry, memory targets and cache rebuild responsibility to each application owner.",
    lever: "Compare hit rate, evictions and peak memory by cache. Keep development usage separate when assessing a production reservation.",
    parts: [
      ["Production B20", "sql", -1, "RE", "Ready", ["Azure Managed Redis B20", 450.72222222222223, "1 Balanced B20 HA cache · primary and replica · 3-year reservation"]],
      ["Log Analytics", "monitor", 0, "OE", "Manage", ["Log Analytics ingestion", 262.2, "100 GB ingested"]],
      ["Development B10", "sql", 1, "CO", "Plan", ["Azure Managed Redis B10", 500.78, "2 single-instance Balanced B10 caches × 730 hours · pay as you go"]],
      ["Key Vault", "catalog", 1, "SE", "Secure", ["Key Vault operations", 3, "100 blocks of 10,000 Standard operations"]],
    ],
    // Capture each cache’s diagnostics and the vault audit trail in the workspace.
    reverse: [2, 3],
    route: {
      source: "Production application",
      steps: [
        { node: 0, boundary: "Production cache", action: "Authenticate over TLS and read an application-scoped key from B20. The development caches stay separate." },
        { node: 1, boundary: "Operations workspace", action: "Send selected diagnostics for connection failures and resource pressure without capturing cached values." },
      ],
    },
  },
  "event-archive": {
    category: "data", owner: "Event platform", environment: "production",
    source: "https://learn.microsoft.com/en-us/azure/architecture/reference-architectures/data/stream-processing-stream-analytics",
    waf: "Pause an archive output in a test job, resume it and reconcile every producer event ID with the final blobs.",
    caf: "Agree on partition keys, schema compatibility and permitted replay windows with each publishing application.",
    lever: "Compare bytes and events per second with the available throughput units. Price retention separately from the incoming event count.",
    parts: [
      ["Event Hubs", "network", -1, "PE", "Ready",
        ["Event Hubs Standard (4 throughput units)", 87.6, "4 Standard throughput units × 730 hours"],
        ["Event Hubs ingress (2B events)", 56, "2,000 million incoming events"]],
      ["Stream Analytics", "app", 0, "PE", "Adopt", ["Stream Analytics (6 streaming units)", 481.8, "6 Standard streaming units × 730 hours"]],
      ["Archive blobs", "blob", 1, "RE", "Govern", ["Telemetry lake, Hot LRS 10 TB", 208, "10,000 GB of retained events · Hot LRS"]],
      ["Log Analytics", "monitor", 1, "OE", "Manage", ["Log Analytics ingestion (50 GB)", 103.5, "50 GB ingested"]],
    ],
    route: {
      source: "Publishing application",
      steps: [
        { node: 0, boundary: "Event ingress", action: "Accept authorized events and partition them by the agreed ordering key." },
        { node: 1, boundary: "Processing job", action: "Read through a dedicated consumer group and preserve event identifiers in the archive output." },
        { node: 2, boundary: "Retained history", action: "Write timestamped batches to the designated container and verify each completed interval." },
      ],
    },
  },
  "branch-firewall": {
    category: "infrastructure", owner: "Network operations", environment: "shared",
    source: "https://learn.microsoft.com/en-us/azure/firewall/tutorial-hybrid-portal",
    waf: "Withdraw a test branch route and restore it. Verify inspection on the forward and return paths and measure how long new sessions take to recover.",
    caf: "Assign owners for on-site devices and Azure route changes. Require a review date and a business owner for each firewall exception.",
    lever: "Separate gateway and firewall hours from tunnel counts, processed traffic and diagnostics when allocating costs to branches.",
    parts: [
      ["VPN Gateway", "network", -1, "RE", "Ready",
        ["VPN Gateway VpnGw2AZ", 394.2, "1 VpnGw2AZ gateway × 730 hours"],
        ["Site-to-site connections", 21.9, "2 additional tunnels above the first 10 × 730 hours"]],
      ["Azure Firewall", "network", 0, "SE", "Secure",
        ["Azure Firewall Standard", 912.5, "1 Standard firewall × 730 hours"],
        ["Firewall data processed (5 TB)", 80, "5,000 GB of inspected traffic"]],
      ["Log Analytics", "monitor", 1, "OE", "Manage", ["Log Analytics ingestion (300 GB)", 218.50, "100 GB ingested"]],
    ],
    route: {
      source: "Branch network",
      steps: [
        { node: 0, boundary: "Site-to-site VPN", action: "Terminate the branch IPsec tunnel and route traffic for approved Azure prefixes to the inspection hub." },
        { node: 1, boundary: "Hub firewall", action: "Apply the branch rule set before forwarding permitted traffic to the application subnet." },
      ],
    },
  },
  "blob-delivery": {
    category: "data", owner: "Catalogue media", environment: "production",
    source: "https://learn.microsoft.com/en-us/azure/storage/blobs/security-recommendations",
    waf: "Publish a test image, verify its checksum and time a rollback to an approved version. Check that expired download links fail.",
    caf: "Assign ownership for publishing, copyright approval, access expiry and the removal of obsolete product images.",
    lever: "Measure delivered bytes per view and compare image compression with a separate CDN estimate. Keep request charges distinct from internet transfer.",
    parts: [
      ["Product images", "blob", -1, "RE", "Ready", ["Product images, Hot LRS 2 TB", 41.6, "2,000 GB of product images · Hot LRS"]],
      ["Internet delivery", "network", 0, "CO", "Plan", ["Internet egress 5 TB", 426.30, "5,000 GB internet egress via the Microsoft network"]],
      ["Log Analytics", "monitor", 0, "OE", "Manage", ["Log Analytics ingestion (100 GB)", 218.50, "100 GB ingested"]],
    ],
    route: {
      source: "Catalogue visitor",
      steps: [
        { node: 0, boundary: "Private container", action: "Verify the signed request and return only the authorized product image over HTTPS." },
        { node: 1, boundary: "Internet egress", action: "Deliver the image bytes to the browser and account for outbound data volume." },
      ],
    },
  },
  "build-runners": {
    category: "apps", owner: "Developer platform", environment: "nonproduction",
    source: "https://learn.microsoft.com/en-us/azure/devops/pipelines/agents/linux-agent?view=azure-devops",
    waf: "Interrupt a test build and rerun it on a fresh agent. Verify artifact integrity and confirm no files from the previous job remain.",
    caf: "Separate build pools by trust level and document who approves changes to the agent image, pipeline permissions and test fixtures.",
    lever: "Compare queue time with paid agent hours. Verify idle VMs deallocate and budget separately for disks retained between jobs.",
    parts: [
      ["Linux agents", "vm", -1, "PE", "Adopt", ["Build agents", 122.88, "4 D4s v5 Linux VMs × 160 hours each · pay as you go"]],
      ["Shared test data", "blob", 0, "SE", "Secure", ["Test data, Hot LRS 500 GB", 10.4, "500 GB of test fixtures · Hot LRS"]],
      ["Log Analytics", "monitor", 0, "OE", "Manage", ["Log Analytics ingestion (20 GB)", 34.5, "20 GB ingested"]],
    ],
    route: {
      source: "Approved pipeline",
      steps: [
        { node: 0, boundary: "Build pool", action: "Assign the job to a clean Linux agent with a scoped identity and the approved build image." },
        { node: 1, boundary: "Test container", action: "Read the fixture version pinned for this run and validate it before executing the test suite." },
      ],
    },
  },
};

export function publicDesign(model: CostModel): { design: Budget; route: TrafficRoute } {
  const { id, templateId, title, purpose } = model;
  if (id === templateId) return { design: designBudget(id), route: trafficRoutes[id] };
  const { parts, route, reverse, ...meta } = scopes[id];
  const { drafts, labels } = modelDrafts(id, model.inputs.map(input => input.initial));
  const positions = new Map(drafts.map((draft, index) => [String(draft.role), index]));
  const parent = new Map(designBudget(templateId).lines.map(line => [line.role, line]));
  const nodes: Component[] = parts.map(([label, icon, from, pillar, area, ...meters], i) =>
    [label, icon, from, meters.map(([role]) => role), meters.map(([, amount]) => amount), pillar, area, reverse?.includes(i)]);
  const lines = parts.flatMap(([component, , , pillar, area, ...meters], node) =>
    meters.map(([role, monthly, basis]) => {
      const index = positions.get(role);
      const origin = parent.get(role);
      if (index === undefined || !origin) throw new Error("Unknown scoped cost role for " + id);
      positions.delete(role);
      // Preserve the original role for quote matching. The label reflects this
      // model's edited count, which can differ from the parent template.
      return {
        ...origin, role, label: labels[index], component, node, monthly, basis,
        pillar: PILLARS[pillar], area: AREAS[area],
      };
    }));
  if (positions.size) throw new Error("Unassigned scoped cost for " + id);
  const design = { ...meta, id, title, purpose, exclusions: model.assumptions[1], nodes, lines, costCenter: "AZ-" + id.toUpperCase() };
  return { design, route };
}
