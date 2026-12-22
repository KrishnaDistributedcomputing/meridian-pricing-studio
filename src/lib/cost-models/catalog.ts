import { additionalWorkloads } from "../architecture/expansion";
import { secondSites } from "./regions";
import { apiUsage, defaultApiProfile } from "./serverless";
import { designFor } from "../architecture/catalog";
import type { WorkDraft } from "../azure/resolve";
import { templateDrafts } from "../templates";
import type { CostModel, ModelInput } from "./types";

function input(label: string, initial: number, max: number, step = 1, min = step): ModelInput {
  return { label, initial, min, max, step };
}
const logs = (initial: number) => input("Log ingestion (GB)", initial, 5000, 10);
const egress = (initial: number) => input("Internet egress (GB)", initial, 100_000, 100);
const waf = input("WAF capacity units", 10, 100);
const api = apiUsage(defaultApiProfile.values);

// Target roles by name so a template reordering can never change which Azure
// meter a control affects. Keep the role for architecture tags and give the
// quote a separate label wherever the original embeds a default quantity.
function editor(drafts: WorkDraft[]) {
  const labels = drafts.map(draft => String(draft.role));
  function line(role: string, label?: string) {
    const index = drafts.findIndex(draft => draft.role === role);
    if (index === -1) throw new Error("Missing cost model role " + role);
    if (label) labels[index] = label;
    return drafts[index];
  }
  return {
    labels,
    count(role: string, value: number, label?: string, notes?: string) {
      const draft = line(role, label);
      if (notes) draft.notes = notes;
      if (draft.kind === "aks") {
        draft.nodes = value; // The AKS resolver prices one OS disk per node.
        return;
      }
      if (draft.kind === "disk") draft.count = value;
      if (draft.kind === "vm" && Array.isArray(draft.disks)) {
        for (const disk of draft.disks) disk.count = disk.count / Number(draft.quantity) * value;
      }
      draft.quantity = value;
    },
    hours(role: string, value: number, label?: string) { line(role, label).hoursPerMonth = value; },
    gb(role: string, value: number, label?: string) { line(role, label).gb = value; },
    usage(role: string, value: number, label?: string) { line(role, label).usage = value; },
    logs(initial: number, value: number) {
      line(`Log Analytics ingestion (${initial} GB)`, `Log Analytics ingestion (${value} GB)`).usage = value;
    },
    waf(value: number) { line("WAF v2 capacity units (10)", `WAF v2 capacity units (${value})`).quantity = value; },
    protectedServers(value: number) {
      line("Defender for Servers P2 (11 servers)", `Defender for Servers P2 (${value} servers)`).quantity = value;
    },
  };
}

type Scenario = {
  id: string;
  category: "Apps" | "AI" | "Data" | "Infrastructure";
  inputs: ModelInput[];
  assumption: string;
  apply?: (bill: ReturnType<typeof editor>, values: number[]) => void;
  drafts?: (values: number[]) => WorkDraft[];
  title?: string;
  purpose?: string;
  exclusions?: string;
  // A focused scenario uses only the named subset of a larger architecture.
  templateId?: string;
  roles?: string[];
};

const scenarios: Scenario[] = [
  {
    id: "three-tier", category: "Apps",
    inputs: [input("Web servers", 2, 50), input("Application servers", 2, 50), waf],
    assumption: "Web servers use pay-as-you-go pricing. Each application server adds a P20 disk and uses a one-year savings plan. SQL stays at four vCores.",
    apply(b, [web, app, capacity]) {
      b.count("Web tier", web);
      b.count("Application tier", app);
      b.waf(capacity);
    },
  },
  {
    id: "avd", category: "Infrastructure",
    purpose: "Run pooled Windows desktops with FSLogix profiles on Azure Files, Bastion access and central diagnostics.",
    inputs: [input("Session hosts", 20, 500), input("Profile storage (GB)", 2000, 100_000, 100), logs(600)],
    assumption: "The starting pool assumes five users per host, a one-year reservation and eligible Windows Hybrid Benefit rights. Size Hot ZRS profiles separately.",
    exclusions: "Allow for user and application licenses, host disks, Azure Files transactions, backups and any external access charges.",
    apply(b, [hosts, profiles, gb]) {
      b.count("AVD session hosts", hosts);
      b.usage("FSLogix profiles", profiles, `FSLogix profiles (${profiles} GB)`);
      b.usage("Log Analytics", gb, `Log Analytics ingestion (${gb} GB)`);
    },
  },
  {
    id: "ai", category: "AI",
    inputs: [input("GPT-4o input (million tokens)", 5, 2000), input("Application VMs", 2, 50), input("Document storage (GB)", 500, 50_000, 50)],
    assumption: "Each million input tokens adds 300,000 output tokens. Global GPT-4o rates use units of 1,000 tokens. The app tier and Hot storage scale independently.",
    apply(b, [tokens, app, data]) {
      b.usage("GPT-4o input tokens (5M)", tokens * 1000, `GPT-4o input tokens (${tokens}M)`);
      b.usage("GPT-4o output tokens (1.5M)", tokens * 300, `GPT-4o output tokens (${tokens * 3 / 10}M)`);
      b.count("RAG application", app);
      b.gb("Document corpus", data);
    },
  },
  {
    id: "backup-archive", category: "Data",
    inputs: [input("Archive storage (TB)", 500, 5000), input("Recent backups (TB)", 50, 2000), input("Geo-redundant copy (TB)", 50, 2000)],
    assumption: "Each TB represents 1,000 GB stored for the month. Size each copy separately. The recent copy uses Cool LRS and the geo-redundant copy uses Cool GRS.",
    apply(b, [archive, recent, geo]) {
      b.gb("Long-term archive, Archive LRS 500 TB", archive * 1000, "Long-term archive");
      b.gb("Recent backups, Cool LRS 50 TB", recent * 1000, "Recent backups");
      b.gb("Geo copy, Cool GRS 50 TB", geo * 1000, "Geo-redundant copy");
    },
  },
  {
    id: "private-app", category: "Apps",
    inputs: [input("App Service workers", 3, 30), waf, logs(100)],
    assumption: "Linux P1v3 workers share a WAF v2 gateway. Three private endpoints, one SQL database and the Key Vault operations allowance stay fixed.",
    apply(b, [workers, capacity, gb]) {
      b.count("App Service P1v3 Linux", workers);
      b.waf(capacity);
      b.logs(100, gb);
    },
  },
  {
    id: "landing-zone", category: "Infrastructure",
    inputs: [input("Protected servers", 20, 2000), input("Firewall traffic (TB)", 5, 500), logs(300)],
    assumption: "Defender for Servers P2 scales with the protected fleet. Each TB adds 1,000 GB of firewall processing. The firewall deployment, VPN, DDoS plan and Bastion stay in place.",
    apply(b, [servers, tb, gb]) {
      b.count("Defender for Servers P2 (20 servers)", servers, `Defender for Servers P2 (${servers} servers)`);
      b.usage("Firewall data processed (5 TB)", tb * 1000, `Firewall data processed (${tb} TB)`);
      b.logs(300, gb);
    },
  },
  {
    id: "ai-docs", category: "AI",
    inputs: [input("Pages read (thousands)", 500, 10_000, 10), input("Document storage (TB)", 5, 200), input("Results storage (GB)", 200, 5000, 10)],
    assumption: "Prebuilt extraction runs on 20% of pages. Per page, budget 800 input and 100 output tokens, 20 Functions executions and 8 GB-seconds of execution time.",
    apply(b, [pages, tb, results]) {
      b.usage("Document Intelligence read (500K pages)", pages, `Document Intelligence read (${pages}K pages)`);
      b.usage("Document Intelligence prebuilt (100K pages)", pages / 5, `Document Intelligence prebuilt (${pages / 5}K pages)`);
      b.usage("GPT-4.1 mini extraction input (400M)", pages * 800, `GPT-4.1 mini extraction input (${pages * 8 / 10}M tokens)`);
      b.usage("GPT-4.1 mini extraction output (50M)", pages * 100, `GPT-4.1 mini extraction output (${pages / 10}M tokens)`);
      b.usage("Functions execution time (4M GB-s)", pages * 8000, `Functions execution time (${pages * 8}K GB-s)`);
      b.usage("Functions executions (10M)", pages * 2000, `Functions executions (${pages * 20}K)`); // Meter counts groups of ten.
      b.gb("Document store, Hot LRS 5 TB", tb * 1000, "Document store");
      b.usage("Extracted results, Cosmos DB storage 200 GB", results, `Extracted results, Cosmos DB storage ${results} GB`);
    },
  },
  {
    id: "iot-streaming", category: "Data",
    inputs: [input("Streaming units", 6, 120, 6), input("Event Hubs events (millions)", 2000, 50_000, 100), input("Telemetry lake (TB)", 10, 500)],
    assumption: "The processor runs continuously. Ingress measures the event count after fan-out. IoT Hub and Event Hubs each retain four units, so check peak throughput separately.",
    apply(b, [units, events, tb]) {
      b.count("Stream Analytics (6 streaming units)", units, `Stream Analytics (${units} streaming units)`);
      b.usage("Event Hubs ingress (2B events)", events, `Event Hubs ingress (${events}M events)`);
      b.gb("Telemetry lake, Hot LRS 10 TB", tb * 1000, "Telemetry lake");
    },
  },
  {
    id: "web-postgres", category: "Apps",
    purpose: "Distribute requests across Linux application servers backed by PostgreSQL Flexible Server.",
    inputs: [input("App servers with disks", 2, 50), input("Hours per app server", 730, 730, 10), egress(500)],
    assumption: "Each app server has a 256 GiB Premium SSD v2 disk. Disks stay provisioned when servers stop. PostgreSQL runs continuously with four vCores.",
    apply(b, [servers, hours, data]) {
      b.count("App tier", servers);
      b.hours("App tier", hours);
      b.gb("Internet egress", data);
    },
  },
  {
    id: "windows-migration", category: "Infrastructure",
    inputs: [input("Application servers", 6, 250), input("File servers", 2, 100), logs(100)],
    assumption: "Each app server adds a P10 disk and each file server adds two E40 disks. Defender covers every VM, including two domain controllers and one SQL host. Compute uses one-year reservations with Windows Hybrid Benefit.",
    apply(b, [app, files, gb]) {
      b.count("Line-of-business app servers", app);
      b.count("File servers", files);
      b.protectedServers(app + files + 3);
      b.logs(100, gb);
    },
  },
  {
    id: "ai-copilot", category: "AI",
    inputs: [input("App Service workers", 2, 30), input("GPT-5 input (million tokens)", 600, 20_000, 10), input("GPT-5 output (million tokens)", 60, 5000, 5)],
    assumption: "Adjust answer generation and app hosting separately. GPT-5 mini routing, embeddings, three AI Search units, semantic ranking and Cosmos DB stay at the starting volume.",
    apply(b, [workers, inbound, outbound]) {
      b.count("App Service P1v3 Linux", workers);
      b.usage("GPT-5 input tokens (600M)", inbound, `GPT-5 input tokens (${inbound}M)`);
      b.usage("GPT-5 output tokens (60M)", outbound, `GPT-5 output tokens (${outbound}M)`);
    },
  },
  {
    id: "data-platform", category: "Data",
    inputs: [input("Analytics lake (TB)", 5, 500), input("Cassandra workers", 3, 60, 1, 3), input("Backup transfer (GB)", 1000, 100_000, 100)],
    assumption: "Each E8s v5 worker adds two P30 data disks. The lake holds 1,000 GB per TB on Hot LRS storage. Replication runs from Canada Central to Canada East.",
    apply(b, [tb, nodes, gb]) {
      b.gb("Analytics lake", tb * 1000);
      b.count("Cassandra E8s v5 workers", nodes);
      b.count("Premium data disks", nodes * 2);
      b.gb("Cross-region backup", gb);
    },
  },
  {
    id: "aks-prod", category: "Apps",
    inputs: [input("AKS application nodes", 4, 100), input("P30 persistent volumes", 4, 250), egress(1000)],
    assumption: "Application nodes each add a P20 OS disk. The three system nodes, one Standard cluster fee and highly available Redis cache stay fixed.",
    exclusions: "Allow for ingress, registry, backups, monitoring and upgrade capacity.",
    apply(b, [nodes, disks, data]) {
      b.count("AKS user pool", nodes);
      b.count("Premium SSD persistent volumes", disks);
      b.gb("Internet egress", data);
    },
  },
  {
    id: "dev-test", category: "Infrastructure",
    inputs: [input("Development VMs", 10, 250), input("Build agents", 2, 50), input("AKS test nodes", 3, 50)],
    assumption: "Each developer VM adds an E10 disk. D4s v5 build agents run continuously. The test cluster uses a Free control plane and three-year reservations for nodes.",
    apply(b, [dev, agents, nodes]) {
      b.count("Developer VMs", dev);
      b.count("Build agents", agents);
      b.count("AKS: Test cluster", nodes);
    },
  },
  {
    id: "ai-gpu-aks", category: "AI",
    inputs: [input("A100 GPU nodes", 2, 32), input("Model storage (TB)", 2, 100), logs(100)],
    assumption: "GPU nodes run on demand for the full month with a P20 disk each. Three reserved CPU nodes, Premium Container Registry and the Basic v2 API gateway stay fixed.",
    apply(b, [nodes, tb, gb]) {
      b.count("AKS GPU pool, NC24ads A100 v4", nodes);
      b.gb("Model weights, Hot LRS 2 TB", tb * 1000, "Model weights");
      b.logs(100, gb);
    },
  },
  {
    id: "sql-ag", category: "Data",
    inputs: [input("Database backups (TB)", 2, 500), input("Data disks per replica", 2, 15), logs(100)],
    assumption: "Both E8s v5 replicas receive the same number of P30 data disks. Each keeps one P20 log disk. Backup capacity uses Cool ZRS at 1,000 GB per TB.",
    apply(b, [tb, disks, gb]) {
      b.gb("Database backups, Cool ZRS 2 TB", tb * 1000, "Database backups");
      b.count("Primary data", disks);
      b.count("Secondary data", disks);
      b.logs(100, gb);
    },
  },
  {
    id: "serverless-api", category: "Apps",
    inputs: [
      input("Log ingestion (GB)", api.logsGB, 5000, 1, 0), input("API calls (millions)", api.callsM, 1000),
      input("Event Hubs throughput units", api.units, 40), input("Events per call", api.eventsPerCall, 100),
      input("Cosmos DB throughput (RU/s)", api.throughput, 100_000, 100, 400), input("Cosmos DB storage (GB)", api.storageGB, 10_000),
    ],
    assumption: "Each call triggers one Function and consumes 0.12 GB-seconds. The host uses 5 GB of Hot LRS storage. Event Hubs and Cosmos DB capacity run for 730 hours. Check peak throughput separately.",
    apply(b, values) {
      const usage = apiUsage(values);
      b.usage("Log Analytics ingestion", usage.logsGB, `Log Analytics ingestion (${usage.logsGB} GB)`);
      b.usage("API Management Consumption", usage.gatewayBlocks, `API Management Consumption (${usage.callsM}M calls)`);
      b.usage("Functions execution time", usage.gbSeconds, `Functions execution time (${usage.gbSeconds / 1000}K GB-s)`);
      b.usage("Functions executions", usage.executionBlocks, `Functions executions (${usage.callsM}M)`);
      b.usage("Event Hubs ingress", usage.eventsM, `Event Hubs ingress (${usage.eventsM}M events)`);
      b.count("Event Hubs Standard throughput", usage.units, `Event Hubs Standard (${usage.units} throughput ${usage.units === 1 ? "unit" : "units"})`);
      b.count("Cosmos DB throughput", usage.throughputBlocks, `Cosmos DB throughput (${usage.throughput} RU/s)`);
      b.usage("Cosmos DB storage", usage.storageGB, `Cosmos DB storage (${usage.storageGB} GB)`);
    },
  },
  {
    id: "canada-dr", category: "Infrastructure",
    purpose: "Keep an application and Azure SQL primary in Canada Central with a warm standby in Canada East.",
    inputs: [input("Standby servers", 2, 100), input("Primary servers", 2, 100), input("Replication traffic (GB)", 500, 100_000, 100)],
    assumption: "Each reserved primary VM has one P30 disk. Standby compute is pay as you go. The two SQL databases stay sized at four and two vCores.",
    exclusions: "Add traffic routing, recovery drills, temporary scale-up and any storage or backup charges. Enter only billable inter-region traffic.",
    apply(b, [standby, primary, gb]) {
      b.count("Passive app", standby);
      b.count("Primary app", primary);
      b.gb("Inter-region replication", gb);
    },
  },
  {
    id: "ai-vision", category: "AI",
    inputs: [input("Preprocessing nodes", 4, 100), input("A100 inference nodes", 2, 32), input("Image storage (TB)", 20, 500)],
    assumption: "F16s v2 preprocessing runs on demand. The A100 inference pool and system nodes use three-year reservations. Event Hubs carries frame references on two throughput units.",
    apply(b, [cpu, gpu, tb]) {
      b.count("AKS: Pre-processing", cpu);
      b.count("AKS: GPU inference (A100)", gpu);
      b.gb("Image and video lake, Hot LRS 20 TB", tb * 1000, "Image and video lake");
    },
  },
  {
    id: "ecommerce", category: "Apps",
    inputs: [input("Order databases", 1, 50), input("Storefront nodes", 6, 100), egress(5000)],
    assumption: "Each order database has four vCores. Reserved storefront nodes include OS disks. The WAF, session cache, Cosmos DB catalogue and product storage stay fixed.",
    apply(b, [databases, nodes, gb]) {
      b.count("SQL Database orders, GP 4 vCore", databases);
      b.count("AKS: Storefront and checkout", nodes);
      b.gb("Internet egress 5 TB", gb, "Internet egress");
    },
  },
  {
    id: "aks", category: "Apps",
    inputs: [input("Application nodes", 6, 100), input("Elasticsearch nodes", 3, 60, 1, 3), input("System nodes", 3, 30, 1, 3)],
    assumption: "System, app and search pools share a single Standard cluster fee. Each node uses a three-year reservation and one P20 OS disk.",
    apply(b, [app, search, system]) {
      b.count("AKS: Shared application workers", app);
      b.count("AKS: Elasticsearch data", search);
      b.count("AKS: System pool", system);
    },
  },
  {
    id: "hpc-batch", category: "Infrastructure",
    purpose: "Schedule restartable rendering tasks on Spot workers, stage inputs in Hot storage and retain output on Cool storage.",
    inputs: [input("Spot workers", 40, 500), input("Hours per worker", 730, 730, 10), input("Finished output (TB)", 50, 2000)],
    assumption: "Two pay-as-you-go schedulers remain online between jobs. Compute uses the current F16s v2 Spot rate for all selected hours. Eviction and price changes can affect actual spend.",
    apply(b, [workers, hours, tb]) {
      b.count("Render / compute workers (Spot)", workers);
      b.hours("Render / compute workers (Spot)", hours);
      b.gb("Finished output, Cool LRS 50 TB", tb * 1000, "Finished output");
    },
  },
  {
    id: "ai-rag", category: "AI",
    inputs: [input("T4 inference VMs", 1, 32), input("Orchestration VMs", 2, 50), input("Document storage (TB)", 2, 100)],
    assumption: "T4 inference uses East US compute. Orchestration and Hot storage remain in Canada Central. Two private endpoints and 200 GB of internet egress stay fixed.",
    apply(b, [gpu, app, tb]) {
      b.count("GPU inference", gpu);
      b.count("Orchestration", app);
      b.gb("Document corpus", tb * 1000);
    },
  },
  {
    id: "redis-cache", templateId: "enterprise-bom", category: "Data",
    roles: ["Azure Managed Redis B20", "Azure Managed Redis B10", "Key Vault operations", "Log Analytics ingestion"],
    title: "Managed Redis cache tiers",
    purpose: "Size a highly available production cache and a separate pool of smaller caches for development teams.",
    inputs: [input("B20 HA caches", 1, 20), input("B10 development caches", 2, 50), logs(100)],
    assumption: "Each B20 cache uses high availability with a three-year reservation. B10 caches use a single pay-as-you-go instance. Key Vault operations and log ingestion are included.",
    exclusions: "This covers the caching layer only. Add application hosts, private networking, data transfer and any persistence or regional recovery charges.",
    apply(b, [prod, dev, gb]) {
      b.count("Azure Managed Redis B20", prod);
      b.count("Azure Managed Redis B10", dev);
      b.usage("Log Analytics ingestion", gb, `Log Analytics ingestion (${gb} GB)`);
    },
  },
  {
    id: "web-active-active", category: "Apps",
    inputs: [input("AKS nodes per region", 4, 100), input("Replication traffic (GB)", 1000, 100_000, 100), egress(4000)],
    assumption: "East US and West US 3 have identical node pools. Each region retains its own gateway and Cosmos DB allocation. Transfer allowances are measured from the primary region.",
    apply(b, [nodes, replication, outbound]) {
      b.count("Primary: AKS app pool", nodes);
      b.count("Secondary: AKS app pool", nodes);
      b.gb("Inter-region replication 1 TB", replication, "Inter-region replication");
      b.gb("Internet egress 4 TB", outbound, "Internet egress");
    },
  },
  {
    id: "file-services", templateId: "windows-migration", category: "Infrastructure",
    roles: ["Domain controllers", "File servers", "Azure Bastion Standard", "Defender for Servers P2 (11 servers)", "Log Analytics ingestion (100 GB)"],
    title: "Windows file services",
    purpose: "Move departmental file shares to Windows VMs with dedicated directory servers, Bastion access and Defender monitoring.",
    inputs: [input("File servers", 2, 100), input("Domain controllers", 2, 10, 1, 2), logs(100)],
    assumption: "Each file server adds two E40 disks and each domain controller adds one P10. All servers use Windows Hybrid Benefit, one-year reservations and Defender P2.",
    exclusions: "This covers file and directory services. Allow for connectivity, backup, extra disk operations and migration overlap. Confirm Windows license eligibility.",
    apply(b, [files, controllers, gb]) {
      b.count("File servers", files);
      b.count("Domain controllers", controllers);
      b.protectedServers(files + controllers);
      b.logs(100, gb);
    },
  },
  {
    id: "ai-agents", category: "AI",
    inputs: [input("Hosted agent vCPUs", 8, 100), input("Worker input (million tokens)", 800, 20_000, 10), input("Worker output (million tokens)", 100, 5000, 5)],
    assumption: "Each hosted vCPU adds 2 GiB of memory for the full month. GPT-5 mini handles worker traffic. Planner tokens, search, API Management and thread storage stay fixed.",
    apply(b, [cpu, inbound, outbound]) {
      b.count("Hosted agent vCPU (8 vCPU)", cpu, `Hosted agents (${cpu} vCPUs)`);
      b.count("Hosted agent memory (16 GiB)", cpu * 2, `Hosted agent memory (${cpu * 2} GiB)`);
      b.usage("GPT-5 mini worker input (800M)", inbound, `GPT-5 mini worker input (${inbound}M tokens)`);
      b.usage("GPT-5 mini worker output (100M)", outbound, `GPT-5 mini worker output (${outbound}M tokens)`);
    },
  },
  {
    id: "event-archive", templateId: "iot-streaming", category: "Data",
    roles: ["Event Hubs Standard (4 throughput units)", "Event Hubs ingress (2B events)", "Stream Analytics (6 streaming units)", "Telemetry lake, Hot LRS 10 TB", "Log Analytics ingestion (50 GB)"],
    title: "Application event archive",
    purpose: "Collect application events in Event Hubs, process them continuously with Stream Analytics and retain the source data in Hot Blob Storage.",
    inputs: [input("Events (millions)", 2000, 50_000, 100), input("Event Hubs throughput units", 4, 40), input("Retained events (TB)", 10, 1000)],
    assumption: "Size incoming events and peak throughput independently. Six streaming units process the stream. The archive uses 1,000 GB per TB and monitoring ingests 50 GB.",
    exclusions: "This covers ingestion, processing and storage. Add event producers, data retrieval, storage operations, indexing, query engines and replay traffic.",
    apply(b, [events, units, tb]) {
      b.usage("Event Hubs ingress (2B events)", events, `Event Hubs ingress (${events}M events)`);
      b.count("Event Hubs Standard (4 throughput units)", units, `Event Hubs Standard (${units} throughput units)`);
      b.gb("Telemetry lake, Hot LRS 10 TB", tb * 1000, "Event archive");
    },
  },
  {
    id: "sap-hana", category: "Apps",
    inputs: [input("SAP application servers", 4, 100), input("Web Dispatchers", 2, 10, 1, 2), input("HANA backups (TB)", 20, 1000)],
    assumption: "Two M64s database VMs and two central services VMs stay provisioned. Each application server adds a P10 disk. All compute uses three-year reservations.",
    apply(b, [servers, web, tb]) {
      b.count("SAP application servers", servers);
      b.count("SAP Web Dispatcher", web);
      b.gb("HANA backups, Cool LRS 20 TB", tb * 1000, "HANA backups");
    },
  },
  {
    id: "branch-firewall", templateId: "landing-zone", category: "Infrastructure",
    roles: ["Azure Firewall Standard", "Firewall data processed (5 TB)", "VPN Gateway VpnGw2AZ", "Site-to-site connections", "Log Analytics ingestion (300 GB)"],
    title: "Branch VPN and firewall",
    purpose: "Connect office networks through a shared VPN gateway and inspect branch traffic with Azure Firewall.",
    inputs: [input("Firewall traffic (TB)", 5, 500), input("Additional billable tunnels", 2, 20, 1, 0), logs(100)],
    assumption: "One VpnGw2AZ and one Standard firewall run continuously. Enter only tunnels above the ten included connections. Each TB adds 1,000 GB of inspected traffic.",
    exclusions: "This covers the branch gateway, inspection and logs. Add public IPs, bandwidth, peering, on-site VPN hardware and any required redundancy.",
    apply(b, [tb, tunnels, gb]) {
      b.usage("Firewall data processed (5 TB)", tb * 1000, `Firewall data processed (${tb} TB)`);
      b.count("Site-to-site connections", tunnels, "Additional billable site-to-site connections", "Only connections beyond the first ten are billed.");
      b.logs(300, gb);
    },
  },
  {
    id: "ai-ptu", category: "AI",
    inputs: [input("Global provisioned units", 50, 2000, 50), input("Overflow input (million tokens)", 500, 20_000, 10), input("Overflow output (million tokens)", 80, 5000, 5)],
    assumption: "Global PTUs run for 730 hours at the hourly rate. Overflow uses GPT-4.1 pay-as-you-go tokens. Confirm the model’s minimum deployment size, increments and quota.",
    apply(b, [ptu, inbound, outbound]) {
      b.count("Provisioned throughput, global (50 PTU)", ptu, `Provisioned throughput, global (${ptu} PTU)`);
      b.usage("Spillover GPT-4.1 input (500M)", inbound * 1000, `Spillover GPT-4.1 input (${inbound}M tokens)`);
      b.usage("Spillover GPT-4.1 output (80M)", outbound * 1000, `Spillover GPT-4.1 output (${outbound}M tokens)`);
    },
  },
  {
    id: "blob-delivery", templateId: "ecommerce", category: "Data",
    roles: ["Product images, Hot LRS 2 TB", "Internet egress 5 TB", "Log Analytics ingestion (100 GB)"],
    title: "Product image delivery",
    purpose: "Estimate the cost of serving images directly from Blob Storage to customers browsing an online catalogue.",
    inputs: [input("Image storage (TB)", 2, 500), egress(5000), logs(100)],
    assumption: "Images use Hot LRS at 1,000 GB per TB. Downloads use the Microsoft network internet egress meter. Adjust log ingestion for your diagnostics policy.",
    exclusions: "This covers media storage, delivery and diagnostics. Add read and write operations, image transformation, CDN or Front Door and storefront compute.",
    apply(b, [tb, downloads, gb]) {
      b.gb("Product images, Hot LRS 2 TB", tb * 1000, "Product images");
      b.gb("Internet egress 5 TB", downloads, "Image downloads");
      b.logs(100, gb);
    },
  },
  {
    id: "build-runners", templateId: "dev-test", category: "Apps",
    roles: ["Build agents", "Test data, Hot LRS 500 GB", "Log Analytics ingestion (20 GB)"],
    title: "Self-hosted build runners",
    purpose: "Run parallel CI jobs on Linux agents with shared test data and central build logs.",
    inputs: [input("Concurrent build agents", 4, 100), input("Hours per agent", 160, 730, 10), input("Test data (GB)", 500, 50_000, 50)],
    assumption: "Each D4s v5 agent runs only for its selected hours. The Hot storage account persists between builds. Diagnostics ingest 20 GB per month.",
    exclusions: "This covers build compute, test data and logs. Add OS disks, pipeline licenses, source control, registry storage and artifact transfers.",
    apply(b, [agents, hours, gb]) {
      b.count("Build agents", agents);
      b.hours("Build agents", hours);
      b.gb("Test data, Hot LRS 500 GB", gb, "Shared test data");
    },
  },
  {
    id: "ai-contact-center", category: "AI",
    inputs: [input("Inbound audio hours", 8000, 8700, 100), input("Speech output (million characters)", 200, 5000, 10), input("Call summaries (thousands)", 200, 5000, 10)],
    assumption: "This models an existing Azure Communication Services deployment. Review onboarding restrictions and plan migration before the September 2028 retirement. Each hour adds 60 Direct Routing minutes and an hour of real-time transcription. Speech synthesis and summaries scale separately. GPT-4.1 mini, safety checks and Cosmos DB stay fixed.",
    apply(b, [hours, chars, calls]) {
      b.hours("Speech to text, real time (8,000 audio hours)", hours, `Speech to text (${hours} audio hours)`);
      b.usage("Direct Routing inbound (480K minutes)", hours * 60, `Direct Routing inbound (${hours * 60} minutes)`);
      b.usage("Neural text to speech (200M characters)", chars, `Neural text to speech (${chars}M characters)`);
      b.usage("Call summaries, Language (200K records)", calls, `Call summaries (${calls}K records)`);
    },
  },
  {
    id: "enterprise-bom", category: "Apps",
    inputs: [input("API VMs", 4, 100), input("Background workers", 6, 200), input("AKS application nodes", 8, 200)],
    assumption: "The messaging tier sends 5 GB to East Asia. Each API VM adds a P20 disk. API VMs, background workers and AKS nodes use three-year reservations. Cassandra, Redis, SQL, the standalone disks and one Defender license stay fixed.",
    apply(b, [api, workers, aks]) {
      b.count("Virtual Machines: API tier", api);
      b.count("Virtual Machines: background workers", workers);
      b.count("AKS: Shared application workers", aks);
    },
  },
  {
    id: "ai-training", category: "AI",
    purpose: "Schedule distributed fine-tuning on H100 virtual machines using versioned training data and container images.",
    inputs: [input("H100 training VMs", 2, 32), input("Hours per training VM", 300, 730, 10), input("Training data (TB)", 20, 1000)],
    assumption: "Each ND96isr H100 v5 VM uses the selected hours. A scheduler, Premium registry and Hot storage stay online between training runs. Check GPU quota before deployment.",
    apply(b, [nodes, hours, tb]) {
      b.count("Training nodes, ND96isr H100 v5 (300 h)", nodes);
      b.hours("Training nodes, ND96isr H100 v5 (300 h)", hours, `Training nodes, ND96isr H100 v5 (${hours} h)`);
      b.gb("Training data, Hot LRS 20 TB", tb * 1000, "Training data");
    },
  },
  {
    id: "tenant-gateway", category: "AI",
    inputs: [input("GPT-5 mini input (million tokens)", 120, 20_000, 10), input("GPT-5 mini output (million tokens)", 30, 5000, 5), logs(50)],
    assumption: "Aggregate token use across all tenants. One API Management Standard v2 unit runs for 730 hours. The first 50 million API operations per month are included. Add overage and scale-out units separately. The 100 GB of Cool storage holds usage exports.",
    apply(b, [inbound, outbound, gb]) {
      b.usage("GPT-5 mini input (120M)", inbound, `GPT-5 mini input (${inbound}M tokens)`);
      b.usage("GPT-5 mini output (30M)", outbound, `GPT-5 mini output (${outbound}M tokens)`);
      b.logs(50, gb);
    },
  },
  {
    id: "ai-mlops", category: "AI",
    inputs: [input("CPU hours per training VM", 250, 730, 10), input("GPU hours per training VM", 200, 730, 10), input("Online endpoint replicas", 3, 50)],
    assumption: "Training uses four D16s v5 CPU workers and two T4 GPU workers for separate schedules. Each D4s v5 endpoint replica runs continuously under a one-year savings plan.",
    apply(b, [cpu, gpu, replicas]) {
      b.hours("CPU training cluster, D16s v5 (250 h)", cpu, `CPU training cluster, D16s v5 (${cpu} h)`);
      b.hours("GPU training cluster, NC4as T4 v3 (200 h)", gpu, `GPU training cluster, NC4as T4 v3 (${gpu} h)`);
      b.count("Online endpoint, D4s v5", replicas);
    },
  },
  {
    id: "ai-content", category: "AI",
    inputs: [input("Text translation (million characters)", 500, 20_000, 10), input("Documents (million characters)", 50, 5000, 5), input("Image checks (thousands)", 500, 10_000, 10)],
    assumption: "Text and document translation use separate character meters. Image safety is billed per thousand checks. Text screening, GPT-4.1 nano drafting and two app workers stay fixed.",
    apply(b, [text, documents, images]) {
      b.usage("Translator text (500M characters)", text, `Translator text (${text}M characters)`);
      b.usage("Translator documents (50M characters)", documents, `Translator documents (${documents}M characters)`);
      b.usage("Content Safety images (500K)", images, `Content Safety images (${images}K)`);
    },
  },
  {
    id: "ai-search", category: "AI",
    inputs: [input("AI Search S2 units", 2, 36), input("Semantic queries (thousands)", 1000, 100_000, 100), input("Embedding input (million tokens)", 2000, 100_000, 100)],
    assumption: "Search capacity runs for the full month. Semantic ranking uses a separate query meter. Embeddings use text-embedding-3-small. The storefront API, WAF and catalogue stay fixed.",
    apply(b, [units, queries, tokens]) {
      b.count("AI Search Standard S2 (2 search units)", units, `AI Search Standard S2 (${units} units)`);
      b.usage("Semantic ranker queries (1M)", queries, `Semantic ranker queries (${queries}K)`);
      b.usage("Embeddings, text-embedding-3-small (2B)", tokens * 1000, `Embeddings, text-embedding-3-small (${tokens}M tokens)`);
    },
  },
  ...additionalWorkloads.map(({ id, category, inputs, assumption, drafts, region }): Scenario => ({
    id, inputs, assumption,
    category: ({ apps: "Apps", data: "Data", infrastructure: "Infrastructure", ai: "AI" } as const)[category],
    drafts: values => drafts(region, values),
  })),
];

export const costModels: CostModel[] = scenarios.map(scenario => {
  const templateId = scenario.templateId ?? scenario.id;
  const design = designFor(templateId);
  const template = templateDrafts(templateId, "");
  if (!design || !template) throw new Error("Missing architecture for " + scenario.id);
  const included = template.drafts.filter(draft => !scenario.roles || scenario.roles.includes(String(draft.role)));
  const meterSites: CostModel["meterSites"] = {};
  const noOsDisk: string[] = [];
  for (const draft of included) {
    const role = String(draft.role);
    meterSites[role] = draft.region === "zone1" && draft.lockRegion === true ? "zone"
      : String(draft.region).toLowerCase() === "global" ? "global"
      : draft.region === secondSites[scenario.id] ? "secondary" : "primary";
    // Premium SSD v2 is data-only. Detached disks elsewhere in a BOM need an
    // explicit mapping before they can be counted as OS coverage for a VM.
    if (draft.kind === "vm" && (!Array.isArray(draft.disks) || !draft.disks.some(d => d.series !== "premium-v2"))) {
      noOsDisk.push(role.replace(/\s*\(\d+ h\)$/, ""));
    }
  }
  const sqlScope = included.some(draft => draft.serviceName === "SQL Database" && draft.productIncludes === "General Purpose - Compute Gen5")
    ? "The Azure SQL compute price excludes licensing, data storage and backup storage. Confirm Azure Hybrid Benefit eligibility or add the license charge."
    : undefined;
  const diskScope = noOsDisk.length ? "The VM charges for " + new Intl.ListFormat("en", {type:"conjunction"}).format(noOsDisk) +
    " exclude OS disks. Check separately listed disks and budget one OS disk per VM unless you use an eligible ephemeral OS disk." : undefined;
  return {
    meterSites, diskScope, sqlScope,
    id: scenario.id, templateId, region: template.info.region, secondaryRegion: secondSites[scenario.id], category: scenario.category,
    title: scenario.title ?? design.title, purpose: scenario.purpose ?? design.purpose,
    inputs: scenario.inputs, assumptions: [scenario.assumption, [scenario.exclusions ?? design.exclusions, diskScope, sqlScope].filter(Boolean).join(" ")],
  };
});

/** Only validated numeric inputs reach this function. Never accept client-supplied SKU, region or price data. */
export function modelDrafts(id: string, values: number[]): { drafts: WorkDraft[]; labels: string[] } {
  const scenario = scenarios.find(item => item.id === id);
  if (!scenario) throw new Error("Unknown cost model.");
  if (scenario.drafts) {
    const drafts = scenario.drafts(values);
    return { drafts, labels: drafts.map(item => String(item.role)) };
  }
  const template = templateDrafts(scenario.templateId ?? id, "");
  if (!template) throw new Error("Missing cost model template.");
  const roles = scenario.roles;
  const drafts = roles ? template.drafts.filter(draft => roles.includes(String(draft.role))) : template.drafts;
  if (roles && drafts.length !== roles.length) throw new Error("Missing cost model lines for " + id);
  const bill = editor(drafts);
  if (!scenario.apply) throw new Error("Missing workload inputs for " + id);
  scenario.apply(bill, values);
  return { drafts, labels: bill.labels };
}
