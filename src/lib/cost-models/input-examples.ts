import type { ModelInput } from "./types";

// Use the design's starting quantity, independent of the user's edits. This keeps
// illustrations stable across resets and lets models reuse a label at different scales.
export function inputExample({ label, initial: n }: ModelInput, locale: string): string {
  const f = (value: number) => value.toLocaleString(locale);
  const count = f(n);
  const hours = (noun: string, unit: string) =>
    `${count} ${noun} × 730 h = ${f(n * 730)} ${unit}-hours.`;
  const monthlyGB = (period: string, periods: number) =>
    `${f(n / periods)} GB × ${periods} ${period} = ${count} GB.`;
  const terabytes = (group: string, groups: number) =>
    `${groups} ${group} × ${f(n * 1000 / groups)} GB = ${count} TB.`;

  switch (label) {
    case "ExpressRoute circuits": return "1 circuit in Toronto gives 2 links at one site.";
    case "ExpressRoute billing zone": return "For a Toronto handoff, choose Zone 1.";
    case "Azure outbound · Blob reads (GB)": return monthlyGB("downloads", 20);
    case "Azure inbound · Blob writes (GB)": return monthlyGB("uploads", 10);
    case "Average Blob storage (GB)":
    case "Stored Blob data (GB)":
    case "Average retained data (GB)":
    case "Average curated storage (GB)":
      return `Equal time at ${f(n * 0.8)} and ${f(n * 1.2)} GB averages ${count} GB.`;
    case "Log ingestion (GB)":
    case "Diagnostic ingestion (GB)":
    case "Identity audit logs (GB/month)":
    case "Analytics logs (GB/month)": return n % 30 ? monthlyGB("workdays", 20) : monthlyGB("days", 30);
    case "App traffic both ways (GB)":
    case "Load balancer data (GB/month)":
      return `${f(n / 5)} GB in + ${f(n * 4 / 5)} GB out = ${count} GB.`;
    case "Spoke app VMs":
    case "Web servers":
    case "Application servers":
    case "Application VMs":
    case "Standby servers":
    case "Orchestration VMs":
    case "Web Dispatchers": return hours("VMs", "VM");
    case "Private queries (millions)": return `20 apps × ${f(n * 50000)} lookups = ${count} million.`;
    case "Private Link traffic (GB)": return `${f(n * 4 / 5)} GB read + ${f(n / 5)} GB written = ${count} GB.`;
    case "Outbound requests (GB)": return monthlyGB("outbound transfers", 100);
    case "Inbound replies (GB)": return monthlyGB("responses", 100);
    case "Static IPv4 addresses": return hours("addresses", "address");
    case "Protected Linux VMs": return `${count} VMs × 1 disk each = ${count} OS disks.`;
    case "Bastion data out (GB)": return `${count} GB sent − 5 GB included = ${f(n - 5)} billable GB.`;
    case "Additional billable tunnels": return `${f(n + 10)} connections − 10 included = ${count} extra tunnels.`;
    case "Firewall traffic (TB)": return terabytes("branches", 5);
    case "Internet egress (GB)": return `${f(n * 100)} downloads × 10 MB = ${count} GB.`;
    case "Backup transfer (GB)": return monthlyGB("backup jobs", 10);
    case "Replication traffic (GB)": return monthlyGB("replication runs", 100);
    case "WAF capacity units": return hours("units", "capacity unit");
    case "Session hosts": return `${f(n * 5)} concurrent users ÷ 5 per VM = ${count} hosts.`;
    case "Profile storage (GB)": return `100 profiles × ${f(n / 100)} GB = ${count} GB.`;
    case "App Service workers":
    case "P1v3 workers": return hours("workers", "worker");
    case "Protected servers": return `${f(n / 2)} app VMs + ${f(n / 2)} web VMs = ${count} servers.`;
    case "App servers with disks": return `${count} servers × 256 GiB = ${f(n * 256)} GiB on disk.`;
    case "Hours per app server":
    case "Hours per worker": return "24 h × 365 days ÷ 12 months = 730 h per VM.";
    case "File servers": return `${count} servers × 2 disks = ${f(n * 2)} data disks.`;
    case "Domain controllers":
    case "Azure domain controllers": return "2 subnets × 1 controller each = 2 VMs.";
    case "Sync hosts (1 active, 2 includes standby)": return "1 live server + 1 staging server = 2 VMs.";
    case "Development VMs": return `2 teams × ${f(n / 2)} VMs = ${count} VMs.`;
    case "Build agents": return hours("agents", "agent");
    case "Concurrent build agents": return `2 pipelines × ${f(n / 2)} parallel jobs = ${count} agents.`;
    case "Hours per agent": return `4 weeks × ${f(n / 4)} h = ${count} h per agent.`;
    case "Primary servers": return `${count} primary VMs × 1 P30 each = ${count} disks.`;
    case "Spot workers": return `4 parallel jobs × ${f(n / 4)} workers = ${count} VMs.`;
    case "SAP application servers": return `${count} app VMs × 1 P10 each = ${count} disks.`;
    case "API VMs": return `${count} API VMs × 1 P20 each = ${count} disks.`;
    case "Background workers": return `3 queues × ${f(n / 3)} workers = ${count} VMs.`;
    case "Average running instances": return `${f(n * 730)} VM-hours ÷ 730 h = ${count} instances.`;
    case "HTTP requests (millions)": return `${f(n * 100000)} visits × 10 requests = ${count} million.`;
    case "Active replica seconds": return `4 replicas × ${f(n / 4)} s = ${count} replica-seconds.`;
    case "Jobs per month (millions)": return `30 days × ${f(n * 1000000 / 30)} jobs = ${count} million.`;
    case "Billed time per job (ms)": return `${count} ms × ${f(1000)} jobs = ${count} seconds.`;
    case "AKS application nodes":
    case "AKS test nodes":
    case "Storefront nodes":
    case "Application nodes":
    case "Elasticsearch nodes":
    case "System nodes":
    case "Preprocessing nodes":
    case "A100 GPU nodes":
    case "A100 inference nodes": return hours("nodes", "node");
    case "AKS nodes per region": return `2 regions × ${count} nodes = ${f(n * 2)} total nodes.`;
    case "P30 persistent volumes": return `2 applications × ${f(n / 2)} disks = ${count} volumes.`;
    case "Cassandra workers": return `${count} workers × 2 P30s = ${f(n * 2)} disks.`;
    case "Data disks per replica": return `${count} data disks × 2 replicas = ${f(n * 2)} disks.`;
    case "Order databases":
    case "Databases on this server": return "1 database × 4 vCores = 4 vCores.";
    case "Provisioned GB per database": return `${f(n * 0.75)} GB of data + ${f(n / 4)} GB free = ${count} GB.`;
    case "Total audit ingestion (GB)": return monthlyGB("daily exports", 20);
    case "B20 HA caches": return "1 shared HA cache for 3 apps counts once.";
    case "B10 development caches": return "2 teams with a cache each need 2 caches.";
    case "Cosmos DB throughput (RU/s)": return `${f(n / 5)} reads/s × 5 RU per read = ${count} RU/s.`;
    case "Cosmos DB storage (GB)": return `${f(n * 0.8)} GB of data + ${f(n * 0.2)} GB of indexes = ${count} GB.`;
    case "Document storage (GB)": return `${f(n * 500)} files × 2 MB = ${count} GB.`;
    case "Document storage (TB)": return terabytes("collections", 10);
    case "Archive storage (TB)": return terabytes("archives", 100);
    case "Recent backups (TB)":
    case "Geo-redundant copy (TB)":
    case "Database backups (TB)":
    case "HANA backups (TB)": return terabytes("backup files", 10);
    case "Results storage (GB)": return monthlyGB("result sets", 100);
    case "Telemetry lake (TB)":
    case "Retained events (TB)": return terabytes("days", 100);
    case "Analytics lake (TB)": return terabytes("datasets", 10);
    case "Model storage (TB)": return terabytes("model versions", 20);
    case "Image storage (TB)": return terabytes("image batches", 100);
    case "Finished output (TB)": return terabytes("completed jobs", 100);
    case "Test data (GB)": return monthlyGB("test suites", 10);
    case "Training data (TB)": return terabytes("training sets", 10);
    case "Image storage (GB)": return `${f(n * 200)} images × 5 MB = ${count} GB.`;
    case "SFTP enabled hours": return `${f(n / 20)} h × 20 business days = ${count} h.`;
    case "Uploads (100,000 files)": return `20 days × ${f(n * 5000)} files = ${count} blocks of ${f(100000)}.`;
    case "Average GB per copy": return `${count} GB × 2 copies = ${f(n * 2)} GB stored.`;
    case "Monthly copy activity runs": return `20 workdays × ${f(n / 20)} runs = ${count} runs.`;
    case "Billed copy DIU-hours": return `8 integration units × ${f(n / 8)} h = ${count} DIU-hours.`;
    case "Billed SQL data processed (TB)": return terabytes("scans", 50);
    case "Read operations (millions)": return `100 queries × ${f(n * 10000)} reads = ${count} million.`;
    case "API calls (millions)": return `${f(n * 100000)} clients × 10 calls = ${count} million.`;
    case "Event Hubs throughput units": return hours(n === 1 ? "unit" : "units", "unit");
    case "Events per call": return `10 calls × ${count} events = ${f(n * 10)} events.`;
    case "Streaming units": return hours("units", "unit");
    case "Event Hubs events (millions)":
    case "Events (millions)": return `${f(n * 1000)} devices × ${f(1000)} events = ${count} million.`;
    case "Pages read (thousands)": return `${count} thousand pages × 20% = ${f(n * 200)} extractions.`;
    case "T4 inference VMs": return "1 VM serving 2 models counts once.";
    case "Hosted agent vCPUs": return `${count} vCPUs × 2 GiB = ${f(n * 2)} GiB RAM.`;
    case "Global provisioned units": return hours("PTUs", "PTU");
    case "Inbound audio hours": return `${f(n * 25)} calls × ${f(2.4)} minutes ÷ 60 = ${count} h.`;
    case "Call summaries (thousands)": return `20 days × ${f(n * 50)} calls = ${count} thousand summaries.`;
    case "H100 training VMs": return `${count} VMs × 300 h = ${f(n * 300)} VM-hours.`;
    case "Hours per training VM": return `10 jobs × ${f(n / 10)} h = ${count} h per VM.`;
    case "CPU hours per training VM": return `4 CPU workers × ${count} h = ${f(n * 4)} VM-hours.`;
    case "GPU hours per training VM": return `2 GPU workers × ${count} h = ${f(n * 2)} VM-hours.`;
    case "Online endpoint replicas": return hours("replicas", "replica");
    case "Image checks (thousands)": return `20 days × ${f(n * 50)} checks = ${count} thousand.`;
    case "AI Search S2 units": return `${count} replicas × 1 partition = ${count} units.`;
    case "Semantic queries (thousands)": return `${f(n * 1000)} ranked queries ÷ ${f(1000)} = ${count} blocks.`;
    case "Exported JSON per destination (% of ingested GB)": return `${f(n * 3)} GB exported ÷ 300 GB ingested = ${count}%.`;
    case "Fleet logs (GB/month)": return `${f(n / 4)} GB per week × 4 weeks = ${count} GB.`;
    case "Additional private endpoints": return `2 new endpoints × 730 h = ${f(1460)} endpoint-hours.`;
    case "Key Vault operations (10,000s)": return `${f(50000)} extra operations ÷ ${f(10000)} = 5 blocks.`;
    case "Additional audit logs (GB)": return "2 extra GB a day × 30 days = 60 GB.";
    case "Recovery copy (GB)": return `4 datasets × 250 GB = ${f(1000)} GB in one copy.`;
  }
  if (label.endsWith("(million tokens)")) {
    const calls = label.startsWith("Embedding") ? 1000000 : label.startsWith("GPT-4o") ? 5000 : 200000;
    return `${f(calls)} calls × ${f(n * 1000000 / calls)} tokens = ${count} million.`;
  }
  if (label.endsWith("(million characters)")) {
    return `${f(n * 1000)} texts × ${f(1000)} characters = ${count} million.`;
  }
  return "";
}
