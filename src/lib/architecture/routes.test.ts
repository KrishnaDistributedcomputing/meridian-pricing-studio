import { describe, expect, it } from "vitest";
import { catalog, designBudget } from "./catalog";
import { trafficRoutes } from "./routes";
import { runbook } from "./runbooks";

// Lock the meaning of the node indexes even if a design is later reordered.
const expected: Record<string, string[]> = {
  expressroute: ["ExpressRoute circuit", "ErGw2AZ gateway", "Private endpoint", "Blob Storage"],
  "site-vpn": ["VPN Gateway", "Hub peering", "Internal load balancer", "Spoke app VMs"],
  "secure-egress": ["Private workers", "NAT Gateway", "Public IP pool", "Internet transfer"],
  bastion: ["Bastion public IP", "Bastion Standard", "Private Linux VMs"],
  "private-dns": ["Inbound resolver", "Private DNS zone", "Blob endpoint", "Private storage"],
  "container-apps": ["Container Apps API", "Product catalogue"],
  "app-service-sql": ["App Service", "SQL Database"],
  "queue-workers": ["Service Bus queue", "Functions workers", "Order receipts"],
  "sftp-ingestion": ["Blob SFTP endpoint", "Landing container", "Event Grid", "Validation function", "Accepted files"],
  "data-factory": ["Data Factory", "Copy runtime", "Landing lake"],
  "sql-modernization": ["SQL private endpoint", "Azure SQL Database", "Database storage"],
  "data-warehouse": ["SQL private endpoint", "Serverless SQL", "Curated lake"],
  "central-monitoring": ["Analytics workspace", "Log data export", "SIEM event stream"],
  "domain-services": ["Entra Connect Sync", "AD DS and DNS", "Directory data disks"],
  "vm-scale-set": ["Internal load balancer", "Linux scale set", "Application objects"],
  "private-app": ["Application Gateway", "App Service", "Azure SQL"],
  "tenant-gateway": ["API Management", "Foundry model"],
  "sql-ag": ["Primary SQL VM", "Secondary SQL VM", "Replica disks"],
  "landing-zone": ["Site VPN", "Hub firewall"],
  avd: ["Session hosts", "FSLogix profiles"],
  "canada-dr": ["Central app", "Central SQL", "East SQL replica"],
  "windows-migration": ["Business app", "SQL Server"],
  "backup-archive": ["Recent backups", "Long-term archive"],
  "sap-hana": ["Web dispatch", "SAP application", "HANA pair"],
  "hpc-batch": ["Job schedulers", "Spot workers", "Rendered output"],
  "dev-test": ["Developer VMs", "Build agents", "Test cluster", "Test SQL"],
  "web-active-active": ["Regional gateways", "Primary AKS", "Primary Cosmos DB", "Secondary Cosmos DB"],
  "enterprise-bom": ["API and egress", "Messaging", "Data and cache"],
  "three-tier": ["Gateway + web firewall", "Web VMs", "Application VMs", "Azure SQL HA"],
  aks: ["Load balancer", "Application workers", "Elasticsearch pool"],
  "serverless-api": ["API Management", "Azure Functions", "Cosmos DB", "Event Hubs"],
  "iot-streaming": ["IoT Hub", "Event Hubs", "Stream Analytics", "Device state"],
  ecommerce: ["Gateway + egress", "AKS storefront", "SQL orders"],
  "web-postgres": ["Load balancer", "App VMs + disks", "PostgreSQL"],
  "aks-prod": ["User pool", "Managed Redis"],
  "data-platform": ["Cassandra workers", "Analytics lake"],
  "ai-rag": ["Orchestration", "GPU inference"],
  ai: ["Chat application", "Document corpus", "GPT-4o responses"],
  "ai-copilot": ["App Service", "Search and ranking", "Routing and answers"],
  "ai-agents": ["Hosted agents", "AI gateway", "Planner and workers"],
  "ai-ptu": ["API Management", "50 provisioned units"],
  "ai-docs": ["Incoming files", "Azure Functions", "Document Intelligence", "Field normalization", "Extracted results"],
  "ai-contact-center": ["Direct Routing", "Speech services", "Agent suggestions"],
  "ai-gpu-aks": ["Gateway and balancer", "AKS inference pool"],
  "ai-training": ["Job scheduler", "H100 training nodes", "Training data"],
  "ai-mlops": ["Container Registry", "Online endpoint", "Endpoint logs"],
  "ai-content": ["Publishing API", "Translation", "Text and image checks"],
  "ai-search": ["Application Gateway", "Storefront API", "Search and embeddings"],
  "ai-vision": ["Event Hubs", "AKS preprocessing", "A100 inference"],
};

describe("architecture traffic paths", () => {
  it("covers every reference architecture", () => {
    const ids = catalog.map(({ id }) => id).sort();
    expect(Object.keys(trafficRoutes).sort()).toEqual(ids);
    expect(Object.keys(expected).sort()).toEqual(ids);
  });

  it("keeps traffic paths and operating instructions valid for other regions", () => {
    for (const [id, route] of Object.entries(trafficRoutes)) {
      expect(JSON.stringify([route, runbook(id)]), id).not.toMatch(/\b(?:Canada|Canadian|East US|West US|US processing)\b/i);
    }
  });

  it.each(catalog)("maps each $id step to its intended cost component exactly once", ({ id, design }) => {
    const { source, steps } = trafficRoutes[id];
    const { lines } = designBudget(id);
    expect(source.trim()).toBeTruthy();
    expect(steps.length).toBeGreaterThan(1);
    expect(new Set(steps.map(step => step.node)).size).toBe(steps.length);
    expect(steps.map(({ node }) => design.nodes[node]?.[0])).toEqual(expected[id]);
    for (const { node, boundary, action } of steps) {
      expect(lines.some(line => line.node === node)).toBe(true);
      expect(boundary.trim()).toBeTruthy();
      expect(action.trim()).toBeTruthy();
    }
  });
});
