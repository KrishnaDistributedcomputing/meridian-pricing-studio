import type { Design } from "./types";

export const patterns: Record<string, Design> = {
  "private-app": {
    title: "App Service with a private backend", owner: "Digital applications", environment: "production",
    purpose: "Accept HTTPS through Application Gateway. Keep the application, secrets and database on private endpoints.",
    waf: "Block direct public access to the app and database. Take one instance offline and test whether the remaining two maintain the agreed response time.",
    caf: "Have the network team validate private DNS from the gateway and application subnets before disabling public access. Assign certificates to a named owner.",
    lever: "Measure gateway capacity and peak requests per instance. Compare three always-on instances with a smaller minimum after testing a failure.",
    exclusions: "Add private DNS, endpoint traffic, SQL storage and backup, outbound data and any additional zone resilience charges. Confirm regional support.",
    source: "https://learn.microsoft.com/en-us/azure/architecture/web-apps/app-service/architectures/baseline-zone-redundant",
    nodes: [
      ["Application Gateway", "network", -1, ["Application Gateway WAF v2", "WAF v2 capacity units (10)", "Standard public IP"], [315.36, 105.12, 3.65], "SE", "Secure"],
      ["App Service", "app", 0, ["App Service P1v3 Linux"], [367.92], "RE", "Ready"],
      ["Azure SQL", "sql", 1, ["Azure SQL Database, GP 4 vCore"], [533.3672], "PE", "Plan"],
      ["Key Vault", "catalog", 1, ["Key Vault operations"], [3.0], "SE", "Secure"],
      ["Diagnostics", "monitor", 1, ["Log Analytics ingestion (100 GB)"], [262.2], "OE", "Manage"],
      ["Private Link", "network", 0, ["Private endpoints"], [21.9], "SE", "Ready"],
    ],
  },
  "tenant-gateway": {
    title: "Shared AI gateway for SaaS tenants", owner: "AI platform", environment: "shared",
    purpose: "Give several tenants access to one model through API Management. Record usage by validated tenant ID for cost allocation.",
    waf: "Saturate one tenant’s quota and check the others stay within their latency targets. Test that forged tenant IDs give no access to another tenant’s quota or logs.",
    caf: "Have platform owners agree on tenant isolation and usage retention. Reconcile each tenant’s usage with the provider bill before chargeback.",
    lever: "Track input and output tokens separately. Allocate fixed gateway spend once, then apportion usage by tenant and model. Metering provides approximate showback.",
    exclusions: "Add any gateway scale units, network isolation, export pipeline, data transfer and extended retention. Confirm model access and quotas in the target geography.",
    source: "https://learn.microsoft.com/en-us/azure/architecture/guide/multitenant/service/foundry-models",
    nodes: [
      ["API Management", "network", -1, ["API Management Standard v2"], [699.997], "SE", "Govern"],
      ["Foundry model", "app", 0, ["GPT-5 mini input (120M)", "GPT-5 mini output (30M)"], [30.0, 60.0], "CO", "Plan"],
      ["Tenant usage logs", "monitor", 0, ["Log Analytics ingestion (50 GB)"], [103.5], "OE", "Manage"],
      ["Usage archive", "blob", 2, ["Usage exports, Cool LRS 100 GB"], [1.52], "CO", "Govern"],
    ],
  },
  "sql-ag": {
    title: "SQL Server Always On", owner: "Database operations", environment: "production",
    purpose: "Replicate a database between two Windows VMs in separate subnets. Use a multi-subnet listener and keep recoverable copies outside the cluster.",
    waf: "Test listener reconnection after losing the primary. Aim for recovery within five minutes, compare commit latency and test a point-in-time restore.",
    caf: "Set a maintenance window with the application owner. Document cluster quorum, identity, DNS and client driver prerequisites before migrating.",
    lever: "Measure write latency and peak IOPS on both replicas before resizing. Compare committed compute with the steady baseline after the pilot.",
    exclusions: "Add SQL Server licensing, OS disks, directory services, quorum witness, network charges and restore operations. Recheck passive replica entitlement before budgeting licenses.",
    source: "https://learn.microsoft.com/en-us/azure/azure-sql/virtual-machines/windows/availability-group-overview?view=azuresql",
    nodes: [
      ["Primary SQL VM", "vm", -1, ["Primary SQL VM"], [671.6], "PE", "Ready"],
      ["Secondary SQL VM", "vm", 0, ["Secondary SQL VM"], [671.6], "RE", "Ready"],
      ["Replica disks", "disk", 1, ["Secondary data", "Secondary log"], [270.34, 73.216], "PE", "Plan"],
      ["Primary disks", "disk", 0, ["Primary data", "Primary log"], [270.34, 73.216], "PE", "Plan"],
      ["SQL backups", "blob", 0, ["Database backups, Cool ZRS 2 TB"], [27.5], "RE", "Manage"],
      ["Cluster telemetry", "monitor", 1, ["Log Analytics ingestion (100 GB)"], [262.2], "OE", "Manage"],
    ],
  },
};
