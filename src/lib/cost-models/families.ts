// Keep presentation order separate from the catalog order used by the pricing API.
// Each short label identifies a service or scenario that distinguishes the card.
export type Family = { id: string; label: string; members: Record<string, string> };
export const families: Family[] = [
  { id: "web", label: "Web apps & APIs", members: {
    "app-service-sql": "App Service", "queue-workers": "Service Bus",
    "private-app": "Private Link", "serverless-api": "Azure Functions", "three-tier": "Azure SQL",
    "web-postgres": "PostgreSQL", ecommerce: "AKS storefront", "web-active-active": "Active-active",
  } },
  { id: "devops", label: "AKS & DevOps", members: {
    "container-apps": "Container Apps", aks: "Elasticsearch", "aks-prod": "Managed Redis", "dev-test": "Dev/test", "build-runners": "Linux agents",
  } },
  { id: "compute", label: "Compute & desktops", members: {
    "vm-scale-set": "VM Scale Sets", avd: "Azure Virtual Desktop", "windows-migration": "Windows Server", "file-services": "SMB",
    "hpc-batch": "Spot VMs", "sap-hana": "SAP HANA", "enterprise-bom": "Enterprise VMs",
  } },
  { id: "hybrid", label: "Hybrid connectivity", members: {
    expressroute: "ExpressRoute", "site-vpn": "Site-to-site VPN", "private-dns": "DNS Private Resolver",
    "domain-services": "AD DS and Entra", bastion: "Azure Bastion",
  } },
  { id: "network", label: "Network & recovery", members: {
    "secure-egress": "NAT Gateway", "central-monitoring": "Azure Monitor",
    "landing-zone": "Hub network", "branch-firewall": "Azure Firewall", "canada-dr": "Disaster recovery", "backup-archive": "Geo-redundancy",
  } },
  { id: "data", label: "Data & storage", members: {
    "data-factory": "Data Factory", "sql-modernization": "SQL migration", "data-warehouse": "Synapse SQL", "sftp-ingestion": "SFTP",
    "sql-ag": "SQL Server", "redis-cache": "Managed Redis", "data-platform": "Cassandra",
    "iot-streaming": "IoT Hub", "event-archive": "Event Hubs", "blob-delivery": "Blob Storage",
  } },
  { id: "ai-apps", label: "AI applications", members: {
    ai: "Azure OpenAI", "ai-copilot": "Knowledge retrieval", "ai-agents": "AI agents", "ai-search": "AI Search",
    "ai-docs": "Document Intelligence", "ai-content": "Translation", "ai-vision": "Computer vision", "ai-contact-center": "Speech",
  } },
  { id: "ai-platforms", label: "AI & ML platforms", members: {
    "tenant-gateway": "API Management", "ai-ptu": "PTUs", "ai-rag": "Private RAG",
    "ai-gpu-aks": "GPU inference", "ai-training": "H100 GPUs", "ai-mlops": "MLOps",
  } },
];

/** Preserve catalog IDs and objects while ordering each picker by workload. */
export function groupedArchitectures<T extends { id: string }>(models: readonly T[]) {
  const remaining = new Map<string, T>();
  for (const model of models) {
    if (!remaining.has(model.id)) remaining.set(model.id, model);
  }

  const groups: { id: string; label: string; items: T[] }[] = [];
  for (const { id, label, members } of families) {
    const items: T[] = [];
    for (const key of Object.keys(members)) {
      const model = remaining.get(key);
      if (!model) continue;
      items.push(model);
      remaining.delete(key);
    }
    if (items.length) groups.push({ id, label, items });
  }
  if (remaining.size) groups.push({ id: "other", label: "Other workloads", items: [...remaining.values()] });
  return groups;
}
