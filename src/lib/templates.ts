import { byWorkload } from "./architecture/expansion";
import type { WorkDraft } from "./azure/resolve";
import { apiUsage, defaultApiProfile } from "./cost-models/serverless";
import type { TemplateCategory } from "./template-categories";

export { TEMPLATE_CATEGORIES, type TemplateCategory } from "./template-categories";

export type TemplateInfo = {
  id: string;
  name: string;
  summary: string;
  lines: number;
  region: string;
  category: TemplateCategory;
};

const serverless = apiUsage(defaultApiProfile.values);
const TEMPLATES: Record<string, { info: TemplateInfo; drafts: (region: string) => WorkDraft[] }> = {
  "enterprise-bom": {
    info: {
      id: "enterprise-bom",
      name: "Enterprise Production Workload — DataDisk — 3 Years RI",
      summary: "A full production BOM: VM groups, four AKS pools, managed disks, Cassandra, and Redis.",
      lines: 27,
      region: "canadacentral",
      category: "apps",
    },
    drafts: (region) => enterprise(region),
  },
  "three-tier": {
    info: {
      id: "three-tier",
      name: "Enterprise 3-tier web + SQL HA",
      summary: "Web tier, application tier, zone-redundant SQL, Premium disks, and a WAF gateway.",
      lines: 6,
      region: "canadacentral",
      category: "apps",
    },
    drafts: (region) => [
      vm(region, "Web tier", "Web", "Standard_D2s_v5", 2, "payg", []),
      vm(region, "Application tier", "App", "Standard_D4s_v5", 2, "sp-1", [{ series: "premium", size: "P20", redundancy: "LRS", count: 2 }]),
      { kind: "meter", role: "SQL Database HA", group: "Data", region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore Zone Redundancy", includeBaseCompute: true, serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      disk(region, "Data disks", "Data", "premium", "P30", 2),
      ...wafGateway(region),
      exact(region, "Standard public IP", "Edge", "Virtual Network", "Standard IPv4 Static Public IP", "Networking", { productName: "IP Addresses" }),
    ],
  },
  aks: {
    info: {
      id: "aks",
      name: "AKS microservices platform",
      summary: "Standard AKS with system, application, and data node pools plus a load balancer.",
      lines: 4,
      region: "canadacentral",
      category: "apps",
    },
    drafts: (region) => [
      aks(region, "AKS: System pool", "Platform", "Standard_D4s_v5", 3, "standard"),
      aks(region, "AKS: Shared application workers", "Platform", "Standard_D8s_v5", 6, "standard", false),
      aks(region, "AKS: Elasticsearch data", "Data", "Standard_E8s_v5", 3, "standard", false),
      loadBalancer(),
    ],
  },
  ai: {
    info: {
      id: "ai",
      name: "GPT-4o chat app (starter)",
      summary: "GPT-4o tokens, a small app tier, and hot storage. Azure OpenAI tokens are billed under Foundry Models, priced here in East US.",
      lines: 4,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      tokens(region, "GPT-4o input tokens (5M)", "AI", "gpt 4o 1120 Inp glbl Tokens", 5000),
      tokens(region, "GPT-4o output tokens (1.5M)", "AI", "gpt 4o 1120 Outp glbl Tokens", 1500),
      vm(region, "RAG application", "App", "Standard_D4s_v5", 2, "payg", []),
      { kind: "storage", role: "Document corpus", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 500 },
    ],
  },
  "canada-dr": {
    info: {
      id: "canada-dr",
      name: "Canada multi-region active-passive DR",
      summary: "Canada Central primary and a smaller Canada East passive copy, with inter-region transfer.",
      lines: 5,
      region: "canadacentral",
      category: "infrastructure",
    },
    drafts: () => [
      { ...vm("canadacentral", "Primary app", "Primary", "Standard_D8s_v5", 2, "ri-1", [{ series: "premium", size: "P30", redundancy: "LRS", count: 2 }]), lockRegion: true },
      { ...vm("canadaeast", "Passive app", "Passive", "Standard_D4s_v5", 2, "payg", []), lockRegion: true },
      { kind: "meter", role: "Primary SQL", group: "Primary", region: "canadacentral", lockRegion: true, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      { kind: "meter", role: "Passive SQL", group: "Passive", region: "canadaeast", lockRegion: true, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "2 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      { kind: "bandwidth", role: "Inter-region replication", group: "Network", region: "canadacentral", mode: "inter-region", gb: 500, destination: "Canada East", lockRegion: true },
    ],
  },
  avd: {
    info: {
      id: "avd",
      name: "AVD 100-user virtual desktop",
      summary: "Twenty Windows session hosts with Hybrid Benefit, sized for about five users each, plus profile storage.",
      lines: 4,
      region: "canadacentral",
      category: "infrastructure",
    },
    drafts: (region) => [
      vm(region, "AVD session hosts", "Desktop", "Standard_D4s_v5", 20, "ri-1", [], "windows-ahb"),
      exact(region, "FSLogix profiles", "Desktop", "Storage", "Hot ZRS Data Stored", "Storage", { productName: "Files v2", skuEquals: "Hot ZRS", usage: 2000 }),
      exact(region, "Azure Bastion", "Access", "Azure Bastion", "Standard Gateway", "Networking"),
      exact(region, "Log Analytics", "Operations", "Log Analytics", "Analytics Logs Data Ingestion", "Management and Governance", { usage: 600 }),
    ],
  },
  "web-postgres": {
    info: {
      id: "web-postgres",
      name: "Enterprise web app + PostgreSQL",
      summary: "Canada Central D4s v5, Premium SSD v2, PostgreSQL Flexible Server, a load balancer, and egress.",
      lines: 4,
      region: "canadacentral",
      category: "apps",
    },
    drafts: (region) => [
      vm(region, "App tier", "App", "Standard_D4s_v5", 2, "payg", [{ series: "premium-v2", size: "256", redundancy: "LRS", count: 2 }]),
      { kind: "meter", role: "PostgreSQL Flexible Server", group: "Data", region, serviceName: "Azure Database for PostgreSQL", productName: "Azure Database for PostgreSQL Flexible Server General Purpose Ddsv5 Series Compute", skuEquals: "vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 4 },
      loadBalancer(),
      { kind: "bandwidth", role: "Internet egress", group: "Network", region, mode: "internet", gb: 500 },
    ],
  },
  "aks-prod": {
    info: {
      id: "aks-prod",
      name: "Production AKS microservices",
      summary: "System and user pools, Managed Redis, Premium SSD volumes, and egress.",
      lines: 5,
      region: "canadacentral",
      category: "apps",
    },
    drafts: (region) => [
      { kind: "aks", role: "AKS system pool", group: "Platform", region, sku: "Standard_D4s_v5", nodes: 3, clusters: 1, tier: "standard", includeClusterFee: true, os: "linux", model: "payg", riBilling: "monthly", hoursPerMonth: 730, osDisk: { series: "premium", size: "P20", redundancy: "LRS" } },
      { kind: "aks", role: "AKS user pool", group: "Platform", region, sku: "Standard_D8s_v5", nodes: 4, clusters: 1, tier: "standard", includeClusterFee: false, os: "linux", model: "payg", riBilling: "monthly", hoursPerMonth: 730, osDisk: { series: "premium", size: "P20", redundancy: "LRS" } },
      { kind: "redis", role: "Managed Redis B10", group: "Cache", region, tier: "Balanced", sku: "B10", quantity: 1, ha: true, model: "payg", hoursPerMonth: 730 },
      { kind: "disk", role: "Premium SSD persistent volumes", group: "Storage", region, series: "premium", size: "P30", redundancy: "LRS", count: 4, quantity: 4 },
      { kind: "bandwidth", role: "Internet egress", group: "Network", region, mode: "internet", gb: 1000 },
    ],
  },
  "ai-rag": {
    info: {
      id: "ai-rag",
      name: "Enterprise AI / RAG workload",
      summary: "D4s v5 orchestration, an NC4as T4 v3 GPU, storage, a private endpoint, and egress.",
      lines: 5,
      region: "canadacentral",
      category: "ai",
    },
    drafts: () => [
      { ...vm("canadacentral", "Orchestration", "App", "Standard_D4s_v5", 2, "payg", []), lockRegion: true },
      { ...vm("eastus", "GPU inference", "AI", "Standard_NC4as_T4_v3", 1, "payg", []), lockRegion: true },
      { kind: "storage", role: "Document corpus", group: "Data", region: "canadacentral", access: "Hot", redundancy: "LRS", gb: 2000, lockRegion: true },
      { ...exact("Global", "Private endpoints", "Network", "Virtual Network", "Standard Private Endpoint", "Networking", { quantity: 2, productName: "Virtual Network Private Link", skuEquals: "Standard" }), lockRegion: true },
      { kind: "bandwidth", role: "Internet egress", group: "Network", region: "canadacentral", mode: "internet", gb: 200, lockRegion: true },
    ],
  },
  "data-platform": {
    info: {
      id: "data-platform",
      name: "Data and analytics platform",
      summary: "Managed Cassandra on E8s v5, Premium disks, hot storage, and cross-region backup transfer.",
      lines: 4,
      region: "canadacentral",
      category: "data",
    },
    drafts: (region) => [
      { kind: "cassandra", role: "Cassandra E8s v5 workers", group: "Data", region, sku: "Apache_Cassandra_Standard_E8s_v5", quantity: 3, hoursPerMonth: 730, disksPerNode: 0, diskGb: 0 },
      { kind: "disk", role: "Premium data disks", group: "Data", region, series: "premium", size: "P30", redundancy: "LRS", count: 6, quantity: 6 },
      { kind: "storage", role: "Analytics lake", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 5000 },
      { kind: "bandwidth", role: "Cross-region backup", group: "Network", region, mode: "inter-region", gb: 1000, destination: "Canada East" },
    ],
  },
  "ai-copilot": {
    info: {
      id: "ai-copilot",
      name: "Enterprise copilot on GPT-5 (RAG)",
      summary: "An internal assistant for about 5,000 staff: GPT-5 answers, GPT-5 mini routing, embeddings, AI Search with semantic ranking, App Service, and Cosmos DB chat history.",
      lines: 12,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      tokens(region, "GPT-5 input tokens (600M)", "Models", "GPT 5 Inpt Glbl 1M Tokens", 600),
      tokens(region, "GPT-5 output tokens (60M)", "Models", "GPT 5 outpt Glbl 1M Tokens", 60),
      tokens(region, "GPT-5 mini routing input (300M)", "Models", "GPT 5 Mini Inpt Glbl 1M Tokens", 300),
      tokens(region, "GPT-5 mini routing output (30M)", "Models", "GPT 5 Mini outpt Glbl 1M Tokens", 30),
      tokens(region, "Embeddings, text-embedding-3-large (100M)", "Models", "text-embedding-3-large-glbl Tokens", 100000),
      exact(region, "AI Search Standard S1 (3 search units)", "Retrieval", "Azure Cognitive Search", "Standard S1 Unit", "Web", { quantity: 3 }),
      exact(region, "Semantic ranker queries (250K)", "Retrieval", "Azure Cognitive Search", "Semantic Ranker queries", "Web", { usage: 250 }),
      exact(region, "App Service P1v3 Linux", "App", "Azure App Service", "P1 v3 App", "Compute", { quantity: 2, productName: "Azure App Service Premium v3 Plan - Linux" }),
      ...cosmos(region, "Chat history", 10, 100),
      exact(region, "Key Vault operations", "Security", "Key Vault", "Operations", "Security", { usage: 100, productIncludes: "Key Vault", skuEquals: "Standard" }),
      logs(region, 100),
    ],
  },
  "ai-agents": {
    info: {
      id: "ai-agents",
      name: "Multi-agent platform on Foundry Agent Service",
      summary: "Hosted agents that plan with GPT-5 and act with GPT-5 mini, an AI gateway on API Management, AI Search for grounding, and Cosmos DB thread storage.",
      lines: 12,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      tokens(region, "GPT-5 planner input (300M)", "Models", "GPT 5 Inpt Glbl 1M Tokens", 300),
      tokens(region, "GPT-5 planner output (40M)", "Models", "GPT 5 outpt Glbl 1M Tokens", 40),
      tokens(region, "GPT-5 mini worker input (800M)", "Models", "GPT 5 Mini Inpt Glbl 1M Tokens", 800),
      tokens(region, "GPT-5 mini worker output (100M)", "Models", "GPT 5 Mini outpt Glbl 1M Tokens", 100),
      exact(region, "Hosted agent vCPU (8 vCPU)", "Agents", "Foundry Tools", "Hosted vCPU Usage", "AI + Machine Learning", { quantity: 8, productName: "Foundry Agents" }),
      exact(region, "Hosted agent memory (16 GiB)", "Agents", "Foundry Tools", "Hosted Memory Usage", "AI + Machine Learning", { quantity: 16, productName: "Foundry Agents" }),
      exact(region, "AI gateway, API Management Standard v2", "Gateway", "API Management", "Standard v2 Unit", "Developer Tools"),
      exact(region, "AI Search Standard S1", "Retrieval", "Azure Cognitive Search", "Standard S1 Unit", "Web"),
      ...cosmos(region, "Agent threads", 20, 200),
      logs(region, 150),
    ],
  },
  "ai-ptu": {
    info: {
      id: "ai-ptu",
      name: "High-volume GPT on provisioned throughput (PTU)",
      summary: "50 global provisioned throughput units for predictable latency, pay-as-you-go GPT-4.1 for spillover, and API Management Premium v2 as the load-balancing AI gateway.",
      lines: 5,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      exact(region, "Provisioned throughput, global (50 PTU)", "Models", "Foundry Models", "Provisioned Managed Global Unit", "AI + Machine Learning", { quantity: 50, productName: "Azure OpenAI" }),
      tokens(region, "Spillover GPT-4.1 input (500M)", "Models", "gpt 4.1 Inp glbl Tokens", 500000),
      tokens(region, "Spillover GPT-4.1 output (80M)", "Models", "gpt 4.1 Outp glbl Tokens", 80000),
      exact(region, "AI gateway, API Management Premium v2", "Gateway", "API Management", "Premium v2 Unit", "Developer Tools"),
      logs(region, 300),
    ],
  },
  "ai-docs": {
    info: {
      id: "ai-docs",
      name: "Intelligent document processing",
      summary: "500K pages a month through Document Intelligence (read and prebuilt models), GPT-4.1 mini extraction, Functions orchestration, Blob storage, and Cosmos DB results.",
      lines: 9,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      exact(region, "Document Intelligence read (500K pages)", "Extraction", "Foundry Tools", "S0 Read Pages", "AI + Machine Learning", { usage: 500, productName: "Azure Document Intelligence" }),
      exact(region, "Document Intelligence prebuilt (100K pages)", "Extraction", "Foundry Tools", "S0 Pre-built Pages", "AI + Machine Learning", { usage: 100, productName: "Azure Document Intelligence" }),
      tokens(region, "GPT-4.1 mini extraction input (400M)", "Models", "gpt 4.1 mini Inp glbl Tokens", 400000),
      tokens(region, "GPT-4.1 mini extraction output (50M)", "Models", "gpt 4.1 mini Outp glbl Tokens", 50000),
      exact(region, "Functions execution time (4M GB-s)", "Orchestration", "Functions", "Standard Execution Time", "Compute", { usage: 4_000_000, productName: "Functions" }),
      exact(region, "Functions executions (10M)", "Orchestration", "Functions", "Standard Total Executions", "Compute", { usage: 1_000_000, productName: "Functions" }),
      { kind: "storage", role: "Document store, Hot LRS 5 TB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 5000 },
      ...cosmos(region, "Extracted results", 10, 200),
    ],
  },
  "ai-contact-center": {
    info: {
      id: "ai-contact-center",
      name: "Voice AI contact center",
      summary: "Existing ACS Direct Routing deployment with 8,000 hours of transcription, speech synthesis, GPT-4.1 mini agent assist, summaries and content safety. Check eligibility and transition plans before expanding.",
      lines: 9,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      exact(region, "Speech to text, real time (8,000 audio hours)", "Speech", "Foundry Tools", "S1 Speech To Text", "AI + Machine Learning", { productName: "Azure Speech", hoursPerMonth: 8000 }),
      exact(region, "Neural text to speech (200M characters)", "Speech", "Foundry Tools", "S1 Neural Text To Speech Characters", "AI + Machine Learning", { usage: 200, productName: "Azure Speech" }),
      tokens(region, "GPT-4.1 mini agent assist input (300M)", "Models", "gpt 4.1 mini Inp glbl Tokens", 300000),
      tokens(region, "GPT-4.1 mini agent assist output (60M)", "Models", "gpt 4.1 mini Outp glbl Tokens", 60000),
      exact(region, "Call summaries, Language (200K records)", "Language", "Foundry Tools", "Standard Summarization Text Records", "AI + Machine Learning", { usage: 200, productName: "Azure Language" }),
      exact(region, "Content Safety text checks (1M records)", "Safety", "Foundry Tools", "Standard Text Records", "AI + Machine Learning", { usage: 1000, productName: "Content Safety" }),
      exact(region, "Direct Routing inbound (480K minutes)", "Telephony", "Voice", "Standard Inbound", "Azure Communication Services", { usage: 480_000, productName: "Direct Routing" }),
      ...cosmos(region, "Call records", 10, 100),
    ],
  },
  "ai-gpu-aks": {
    info: {
      id: "ai-gpu-aks",
      name: "Self-hosted open models on AKS GPUs",
      summary: "Run open-weight models (Llama, Phi, Mistral) on an AKS A100 GPU pool, with a CPU system pool, Premium Container Registry, model-weight storage, and an API gateway.",
      lines: 7,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      aks(region, "AKS system pool", "Platform", "Standard_D4s_v5", 3, "standard"),
      { ...aks(region, "AKS GPU pool, NC24ads A100 v4", "Inference", "Standard_NC24ads_A100_v4", 2, "standard", false), model: "payg" },
      exact(region, "Container Registry Premium", "Platform", "Container Registry", "Premium Registry Unit", "Containers", { skuEquals: "Premium" }),
      { kind: "storage", role: "Model weights, Hot LRS 2 TB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 2000 },
      exact(region, "API gateway, API Management Basic v2", "Gateway", "API Management", "Basic v2 Unit", "Developer Tools"),
      loadBalancer(),
      logs(region, 100),
    ],
  },
  "ai-training": {
    info: {
      id: "ai-training",
      name: "GPU training cluster for fine-tuning",
      summary: "Two ND H100 v5 nodes for 300 hours of fine-tuning a month, a CPU head node, 20 TB of training data, a container registry, and monitoring.",
      lines: 5,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      { ...vm(region, "Training nodes, ND96isr H100 v5 (300 h)", "Training", "Standard_ND96isr_H100_v5", 2, "payg", []), hoursPerMonth: 300 },
      vm(region, "Head node and scheduler", "Training", "Standard_D8s_v5", 1, "payg", [{ series: "premium", size: "P30", redundancy: "LRS", count: 1 }]),
      { kind: "storage", role: "Training data, Hot LRS 20 TB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 20000 },
      exact(region, "Container Registry Premium", "Platform", "Container Registry", "Premium Registry Unit", "Containers", { skuEquals: "Premium" }),
      logs(region, 50),
    ],
  },
  "ai-mlops": {
    info: {
      id: "ai-mlops",
      name: "MLOps on Azure Machine Learning",
      summary: "Classic ML at scale: CPU and T4 GPU training clusters that scale to zero, a managed online endpoint, the workspace's storage, registry, Key Vault, and logs.",
      lines: 7,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      { ...vm(region, "CPU training cluster, D16s v5 (250 h)", "Training", "Standard_D16s_v5", 4, "payg", []), hoursPerMonth: 250 },
      { ...vm(region, "GPU training cluster, NC4as T4 v3 (200 h)", "Training", "Standard_NC4as_T4_v3", 2, "payg", []), hoursPerMonth: 200 },
      vm(region, "Online endpoint, D4s v5", "Serving", "Standard_D4s_v5", 3, "sp-1", []),
      { kind: "storage", role: "Workspace data, Hot LRS 5 TB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 5000 },
      exact(region, "Container Registry Premium", "Platform", "Container Registry", "Premium Registry Unit", "Containers", { skuEquals: "Premium" }),
      exact(region, "Key Vault operations", "Security", "Key Vault", "Operations", "Security", { usage: 50, productIncludes: "Key Vault", skuEquals: "Standard" }),
      logs(region, 80),
    ],
  },
  "ai-content": {
    info: {
      id: "ai-content",
      name: "Multilingual content and safety",
      summary: "Translate 500M characters a month, translate documents, screen text and images with Content Safety, and draft with GPT-4.1 nano behind an App Service API.",
      lines: 8,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      exact(region, "Translator text (500M characters)", "Language", "Foundry Tools", "S1 Characters", "AI + Machine Learning", { usage: 500, productName: "Translator Text" }),
      exact(region, "Translator documents (50M characters)", "Language", "Foundry Tools", "S1 Document Characters", "AI + Machine Learning", { usage: 50, productName: "Translator Text" }),
      exact(region, "Content Safety text (3M records)", "Safety", "Foundry Tools", "Standard Text Records", "AI + Machine Learning", { usage: 3000, productName: "Content Safety" }),
      exact(region, "Content Safety images (500K)", "Safety", "Foundry Tools", "Standard Images", "AI + Machine Learning", { usage: 500, productName: "Content Safety" }),
      tokens(region, "GPT-4.1 nano drafting input (500M)", "Models", "gpt 4.1 nano Inp glbl Tokens", 500000),
      tokens(region, "GPT-4.1 nano drafting output (100M)", "Models", "gpt 4.1 nano Outp glbl Tokens", 100000),
      exact(region, "App Service P1v3 Linux", "App", "Azure App Service", "P1 v3 App", "Compute", { quantity: 2, productName: "Azure App Service Premium v3 Plan - Linux" }),
      logs(region, 50),
    ],
  },
  "ai-search": {
    info: {
      id: "ai-search",
      name: "AI product search for e-commerce",
      summary: "Vector and hybrid search over a large catalog: AI Search S2, small embeddings, semantic ranking, a WAF gateway, App Service, and Cosmos DB for the catalog.",
      lines: 8,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      exact(region, "AI Search Standard S2 (2 search units)", "Retrieval", "Azure Cognitive Search", "Standard S2 Unit", "Web", { quantity: 2 }),
      tokens(region, "Embeddings, text-embedding-3-small (2B)", "Models", "text-embedding-3-small-glbl Tokens", 2_000_000),
      exact(region, "Semantic ranker queries (1M)", "Retrieval", "Azure Cognitive Search", "Semantic Ranker queries", "Web", { usage: 1000 }),
      exact(region, "Storefront API, App Service P2v3 Linux", "App", "Azure App Service", "P2 v3 App", "Compute", { quantity: 3, productName: "Azure App Service Premium v3 Plan - Linux" }),
      ...wafGateway(region),
      ...cosmos(region, "Product catalog", 40, 500),
      { kind: "bandwidth", role: "Internet egress", group: "Network", region, mode: "internet", gb: 2000 },
    ],
  },
  "serverless-api": {
    info: {
      id: "serverless-api",
      name: "Serverless event-driven API",
      summary: `${defaultApiProfile.name} models ${serverless.callsM} million calls per month, one Function invocation per call and ${serverless.eventsM} million events. Includes Event Hubs, Cosmos DB, logs and Functions host storage.`,
      lines: 9,
      region: "eastus",
      category: "apps",
    },
    drafts: (region) => [
      exact(region, "API Management Consumption", "Gateway", "API Management", "Consumption Calls", "Developer Tools", { usage: serverless.gatewayBlocks }),
      exact(region, "Functions execution time", "Compute", "Functions", "Standard Execution Time", "Compute", { usage: serverless.gbSeconds, productName: "Functions" }),
      exact(region, "Functions executions", "Compute", "Functions", "Standard Total Executions", "Compute", { usage: serverless.executionBlocks, productName: "Functions" }),
      exact(region, "Event Hubs Standard throughput", "Events", "Event Hubs", "Standard Throughput Unit", "Internet of Things", { quantity: serverless.units }),
      exact(region, "Event Hubs ingress", "Events", "Event Hubs", "Standard Ingress Events", "Internet of Things", { usage: serverless.eventsM }),
      exact(region, "Cosmos DB throughput", "Data", "Azure Cosmos DB", "100 RU/s", "Databases", { productName: "Azure Cosmos DB", skuEquals: "RUs", quantity: serverless.throughputBlocks }),
      exact(region, "Cosmos DB storage", "Data", "Azure Cosmos DB", "Data Stored", "Databases", { productName: "Azure Cosmos DB", skuEquals: "RUs", usage: serverless.storageGB }),
      { ...logs(region, serverless.logsGB), role: "Log Analytics ingestion" },
      { kind: "storage", role: "Functions host storage", group: "Storage", region, access: "Hot", redundancy: "LRS", gb: 5 },
    ],
  },
  "iot-streaming": {
    info: {
      id: "iot-streaming",
      name: "IoT telemetry and real-time analytics",
      summary: "Devices into IoT Hub, Event Hubs fan-out, Stream Analytics jobs, a hot telemetry lake, and Cosmos DB for device state.",
      lines: 8,
      region: "eastus",
      category: "data",
    },
    drafts: (region) => [
      exact(region, "IoT Hub S1 (4 units)", "Ingest", "IoT Hub", "S1 Unit", "Internet of Things", { quantity: 4, productName: "IoT Hub" }),
      exact(region, "Event Hubs Standard (4 throughput units)", "Ingest", "Event Hubs", "Standard Throughput Unit", "Internet of Things", { quantity: 4 }),
      exact(region, "Event Hubs ingress (2B events)", "Ingest", "Event Hubs", "Standard Ingress Events", "Internet of Things", { usage: 2000 }),
      exact(region, "Stream Analytics (6 streaming units)", "Processing", "Stream Analytics", "Standard Streaming Unit", "Analytics", { quantity: 6 }),
      { kind: "storage", role: "Telemetry lake, Hot LRS 10 TB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 10000 },
      ...cosmos(region, "Device state", 20, 100),
      logs(region, 50),
    ],
  },
  "landing-zone": {
    info: {
      id: "landing-zone",
      name: "Hub-and-spoke landing zone",
      summary: "The shared hub most enterprises start with: Azure Firewall, a VPN gateway with two site links, DDoS Network Protection, Bastion, Defender for Servers, and central logs.",
      lines: 9,
      region: "eastus",
      category: "infrastructure",
    },
    drafts: (region) => [
      exact(region, "Azure Firewall Standard", "Hub", "Azure Firewall", "Standard Deployment", "Networking"),
      exact(region, "Firewall data processed (5 TB)", "Hub", "Azure Firewall", "Standard Data Processed", "Networking", { usage: 5000 }),
      exact(region, "VPN Gateway VpnGw2AZ", "Hub", "VPN Gateway", "VpnGw2AZ", "Networking", { skuEquals: "VpnGw2AZ" }),
      { ...exact(region, "Site-to-site connections", "Hub", "VPN Gateway", "S2S Connection", "Networking", { quantity: 0, skuEquals: "VpnGw2AZ" }), notes: "Two tunnels are included in VpnGw2AZ. Enter only additional tunnels above the first ten as the billable quantity." },
      exact(region, "DDoS Network Protection plan", "Hub", "Azure DDOS Protection", "Network Protection Plan", "Networking"),
      exact(region, "Azure Bastion Standard", "Access", "Azure Bastion", "Standard Gateway", "Networking"),
      { ...exact(region, "Defender for Servers P2 (20 servers)", "Security", "Microsoft Defender for Cloud", "Standard P2 Node", "Security", { productName: "Microsoft Defender for Servers", skuEquals: "Standard P2" }), quantity: 20 },
      exact(region, "Key Vault operations", "Security", "Key Vault", "Operations", "Security", { usage: 100, productIncludes: "Key Vault", skuEquals: "Standard" }),
      logs(region, 300),
    ],
  },
  "sap-hana": {
    info: {
      id: "sap-hana",
      name: "SAP S/4HANA on Azure (production, HA pair)",
      summary: "An M-series HANA HA pair on 3-year reservations, ASCS and application servers, Premium data and log disks, and HANA backups on Cool storage.",
      lines: 8,
      region: "eastus",
      category: "apps",
    },
    drafts: (region) => [
      vm(region, "HANA database, HA pair", "SAP database", "Standard_M64s", 2, "ri-3", [{ series: "premium", size: "P30", redundancy: "LRS", count: 8 }]),
      vm(region, "ASCS / ERS cluster", "SAP central services", "Standard_E4s_v5", 2, "ri-3", [{ series: "premium", size: "P10", redundancy: "LRS", count: 2 }]),
      vm(region, "SAP application servers", "SAP application", "Standard_E16s_v5", 4, "ri-3", [{ series: "premium", size: "P10", redundancy: "LRS", count: 4 }]),
      vm(region, "SAP Web Dispatcher", "SAP application", "Standard_D2s_v5", 2, "ri-3", []),
      disk(region, "HANA shared volume", "SAP database", "premium", "P40", 2),
      { kind: "storage", role: "HANA backups, Cool LRS 20 TB", group: "Backup", region, access: "Cool", redundancy: "LRS", gb: 20000 },
      loadBalancer(),
      logs(region, 100),
    ],
  },
  "ecommerce": {
    info: {
      id: "ecommerce",
      name: "E-commerce storefront with cache and catalog",
      summary: "A WAF-fronted storefront on AKS, Managed Redis for sessions and carts, Cosmos DB for the catalog, SQL for orders, blob for product images, and internet egress.",
      lines: 11,
      region: "eastus",
      category: "apps",
    },
    drafts: (region) => [
      ...wafGateway(region, 20),
      aks(region, "AKS: System pool", "Platform", "Standard_D4s_v5", 3, "standard"),
      aks(region, "AKS: Storefront and checkout", "Platform", "Standard_D8s_v5", 6, "standard", false),
      { kind: "redis", role: "Managed Redis B10 (sessions, carts)", group: "Cache", region, tier: "Balanced", sku: "B10", quantity: 1, ha: true, model: "payg", hoursPerMonth: 730 },
      ...cosmos(region, "Product catalog", 40, 200),
      { kind: "meter", role: "SQL Database orders, GP 4 vCore", group: "Data", region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      { kind: "storage", role: "Product images, Hot LRS 2 TB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 2000 },
      { kind: "bandwidth", role: "Internet egress 5 TB", group: "Network", region, mode: "internet", gb: 5000 },
      logs(region, 100),
    ],
  },
  "windows-migration": {
    info: {
      id: "windows-migration",
      name: "Windows Server lift-and-shift (Azure Hybrid Benefit)",
      summary: "Domain controllers, file servers, line-of-business app servers and a SQL Server VM moved as-is, with Hybrid Benefit and 1-year reservations, plus Bastion and Defender.",
      lines: 7,
      region: "eastus",
      category: "infrastructure",
    },
    drafts: (region) => [
      vm(region, "Domain controllers", "Identity", "Standard_D2s_v5", 2, "ri-1", [{ series: "premium", size: "P10", redundancy: "LRS", count: 2 }], "windows-ahb"),
      vm(region, "File servers", "Files", "Standard_D4s_v5", 2, "ri-1", [{ series: "standard-ssd", size: "E40", redundancy: "LRS", count: 4 }], "windows-ahb"),
      vm(region, "Line-of-business app servers", "App", "Standard_D4s_v5", 6, "ri-1", [{ series: "premium", size: "P10", redundancy: "LRS", count: 6 }], "windows-ahb"),
      vm(region, "SQL Server VM", "Data", "Standard_E16s_v5", 1, "ri-1", [{ series: "premium", size: "P30", redundancy: "LRS", count: 4 }], "windows-ahb"),
      exact(region, "Azure Bastion Standard", "Access", "Azure Bastion", "Standard Gateway", "Networking"),
      { ...exact(region, "Defender for Servers P2 (11 servers)", "Security", "Microsoft Defender for Cloud", "Standard P2 Node", "Security", { productName: "Microsoft Defender for Servers", skuEquals: "Standard P2" }), quantity: 11 },
      logs(region, 100),
    ],
  },
  "hpc-batch": {
    info: {
      id: "hpc-batch",
      name: "HPC and batch rendering farm",
      summary: "Compute-optimized workers on Spot for interruptible jobs, a small always-on scheduler, a scratch lake, and output storage that moves to Cool.",
      lines: 5,
      region: "eastus",
      category: "infrastructure",
    },
    drafts: (region) => [
      vm(region, "Render / compute workers (Spot)", "Compute", "Standard_F16s_v2", 40, "spot", []),
      vm(region, "Job scheduler", "Control", "Standard_D4s_v5", 2, "payg", [{ series: "premium", size: "P10", redundancy: "LRS", count: 2 }]),
      { kind: "storage", role: "Scratch and input data, Hot LRS 20 TB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 20000 },
      { kind: "storage", role: "Finished output, Cool LRS 50 TB", group: "Data", region, access: "Cool", redundancy: "LRS", gb: 50000 },
      logs(region, 20),
    ],
  },
  "dev-test": {
    info: {
      id: "dev-test",
      name: "Shared dev/test environment",
      summary: "Burstable developer VMs, a small AKS cluster on the Free tier, a GP SQL database, and modest storage: a cheap, right-sized non-production estate.",
      lines: 6,
      region: "eastus",
      category: "apps",
    },
    drafts: (region) => [
      vm(region, "Developer VMs", "Dev", "Standard_B2ms", 10, "payg", [{ series: "standard-ssd", size: "E10", redundancy: "LRS", count: 10 }]),
      vm(region, "Build agents", "CI", "Standard_D4s_v5", 2, "payg", []),
      aks(region, "AKS: Test cluster", "Platform", "Standard_D4s_v5", 3, "free"),
      { kind: "meter", role: "SQL Database test, GP 4 vCore", group: "Data", region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      { kind: "storage", role: "Test data, Hot LRS 500 GB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 500 },
      logs(region, 20),
    ],
  },
  "backup-archive": {
    info: {
      id: "backup-archive",
      name: "Long-term backup and archive",
      summary: "Tiered retention for compliance: recent copies on Cool, years of history on Archive, geo-redundant copies on Cool GRS, and Key Vault for the encryption keys.",
      lines: 4,
      region: "eastus",
      category: "data",
    },
    drafts: (region) => [
      { kind: "storage", role: "Recent backups, Cool LRS 50 TB", group: "Backup", region, access: "Cool", redundancy: "LRS", gb: 50000 },
      { kind: "storage", role: "Long-term archive, Archive LRS 500 TB", group: "Archive", region, access: "Archive", redundancy: "LRS", gb: 500000 },
      { kind: "storage", role: "Geo copy, Cool GRS 50 TB", group: "Backup", region, access: "Cool", redundancy: "GRS", gb: 50000 },
      exact(region, "Key Vault operations", "Security", "Key Vault", "Operations", "Security", { usage: 100, productIncludes: "Key Vault", skuEquals: "Standard" }),
    ],
  },
  "web-active-active": {
    info: {
      id: "web-active-active",
      name: "Multi-region active-active web app",
      summary: "The same AKS app tier and WAF gateway in two US regions, Cosmos DB in each, cross-region replication traffic, and internet egress.",
      lines: 14,
      region: "eastus",
      category: "apps",
    },
    drafts: (region) => {
      const second = region === "westus3" ? "eastus" : "westus3";
      const site = (where: string, label: string): WorkDraft[] => [
        ...wafGateway(where).map((draft) => ({ ...draft, role: `${label}: ${String(draft.role)}`, lockRegion: where !== region })),
        { ...aks(where, `${label}: AKS app pool`, "Platform", "Standard_D8s_v5", 4, "standard"), lockRegion: where !== region },
        ...cosmos(where, label, 20, 100).map((draft) => ({ ...draft, lockRegion: where !== region })),
      ];
      return [
        ...site(region, "Primary"),
        ...site(second, "Secondary"),
        { kind: "bandwidth", role: "Inter-region replication 1 TB", group: "Network", region, mode: "inter-region", gb: 1000, destination: second === "eastus" ? "East US" : "West US 3" },
        { kind: "bandwidth", role: "Internet egress 4 TB", group: "Network", region, mode: "internet", gb: 4000 },
        logs(region, 150),
        loadBalancer(),
      ];
    },
  },
  "private-app": {
    info: {
      id: "private-app", name: "App Service with a private backend",
      summary: "Application Gateway screens HTTPS requests to three App Service instances. Private endpoints connect the app, Azure SQL Database and Key Vault.",
      lines: 8, region: "canadacentral", category: "apps",
    },
    drafts: (region) => [
      ...wafGateway(region),
      exact(region, "Standard public IP", "Edge", "Virtual Network", "Standard IPv4 Static Public IP", "Networking", { productName: "IP Addresses" }),
      exact(region, "App Service P1v3 Linux", "App", "Azure App Service", "P1 v3 App", "Compute", { quantity: 3, productName: "Azure App Service Premium v3 Plan - Linux" }),
      { ...exact("Global", "Private endpoints", "Network", "Virtual Network", "Standard Private Endpoint", "Networking", { quantity: 3, productName: "Virtual Network Private Link", skuEquals: "Standard" }), lockRegion: true },
      { kind: "meter", role: "Azure SQL Database, GP 4 vCore", group: "Data", region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      exact(region, "Key Vault operations", "Security", "Key Vault", "Operations", "Security", { usage: 100, productIncludes: "Key Vault", skuEquals: "Standard" }),
      logs(region, 100),
    ],
  },
  "tenant-gateway": {
    info: {
      id: "tenant-gateway", name: "Shared AI gateway for SaaS tenants",
      summary: "Meter shared model requests at API Management, enforce a quota per tenant and record token usage for showback.",
      lines: 5, region: "eastus", category: "ai",
    },
    drafts: (region) => [
      exact(region, "API Management Standard v2", "Gateway", "API Management", "Standard v2 Unit", "Developer Tools"),
      tokens(region, "GPT-5 mini input (120M)", "Models", "GPT 5 Mini Inpt Glbl 1M Tokens", 120),
      tokens(region, "GPT-5 mini output (30M)", "Models", "GPT 5 Mini outpt Glbl 1M Tokens", 30),
      logs(region, 50),
      { kind: "storage", role: "Usage exports, Cool LRS 100 GB", group: "Operations", region, access: "Cool", redundancy: "LRS", gb: 100 },
    ],
  },
  "sql-ag": {
    info: {
      id: "sql-ag", name: "SQL Server Always On across two subnets",
      summary: "Two Windows VMs host a SQL Server availability group across two subnets. Separate disks hold data and logs. Budget for backups and monitoring.",
      lines: 8, region: "canadacentral", category: "infrastructure",
    },
    drafts: (region) => [
      vm(region, "Primary SQL VM", "Primary", "Standard_E8s_v5", 1, "payg", [], "windows"),
      vm(region, "Secondary SQL VM", "Secondary", "Standard_E8s_v5", 1, "payg", [], "windows"),
      disk(region, "Primary data", "Primary", "premium", "P30", 2),
      disk(region, "Primary log", "Primary", "premium", "P20", 1),
      disk(region, "Secondary data", "Secondary", "premium", "P30", 2),
      disk(region, "Secondary log", "Secondary", "premium", "P20", 1),
      { kind: "storage", role: "Database backups, Cool ZRS 2 TB", group: "Backup", region, access: "Cool", redundancy: "ZRS", gb: 2000 },
      logs(region, 100),
    ],
  },
  "ai-vision": {
    info: {
      id: "ai-vision",
      name: "Computer vision inference on GPU",
      summary: "A100 GPU nodes on AKS for image and video inference, a CPU pool for pre-processing, Event Hubs to queue frames, and a hot image lake.",
      lines: 6,
      region: "eastus",
      category: "ai",
    },
    drafts: (region) => [
      aks(region, "AKS: System pool", "Platform", "Standard_D4s_v5", 3, "standard"),
      aks(region, "AKS: GPU inference (A100)", "Inference", "Standard_NC24ads_A100_v4", 2, "standard", false),
      { ...aks(region, "AKS: Pre-processing", "Inference", "Standard_F16s_v2", 4, "standard", false), model: "payg" },
      exact(region, "Event Hubs Standard (2 throughput units)", "Ingest", "Event Hubs", "Standard Throughput Unit", "Internet of Things", { quantity: 2 }),
      { kind: "storage", role: "Image and video lake, Hot LRS 20 TB", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 20000 },
      logs(region, 50),
    ],
  },
  ...byWorkload(({ id, region, category, design, inputs, drafts }) => {
    const defaults = inputs.map(input => input.initial);
    return {
      info: { id, region, category, name: design.title, summary: design.purpose, lines: drafts(region, defaults).length },
      drafts: (site: string) => drafts(site, defaults),
    };
  }),
};

export function templateList(): TemplateInfo[] {
  return Object.values(TEMPLATES).map((template) => ({ ...template.info, lines: template.drafts(template.info.region).length }));
}

export function templateDrafts(id: string, region: string): { info: TemplateInfo; drafts: WorkDraft[] } | null {
  const template = Object.hasOwn(TEMPLATES, id) ? TEMPLATES[id] : undefined;
  if (!template) return null;
  return { info: template.info, drafts: template.drafts(region || template.info.region) };
}

function enterprise(region: string): WorkDraft[] {
  const disks: WorkDraft[] = [
    ["P10", "premium", 4],
    ["P20", "premium", 8],
    ["P50", "premium", 2],
    ["E1", "standard-ssd", 10],
    ["E4", "standard-ssd", 6],
    ["E6", "standard-ssd", 4],
    ["E10", "standard-ssd", 6],
    ["E15", "standard-ssd", 4],
    ["E20", "standard-ssd", 4],
    ["E40", "standard-ssd", 2],
    ["S15", "standard-hdd", 4],
  ].map(([size, series, count]) => disk(region, `Managed disks ${size}`, "Storage", series as "premium", size as string, count as number));
  return [
    vm(region, "Virtual Machines: GMB / AMQ (VM) - 3 VM", "Messaging", "Standard_E2s_v5", 3, "ri-3", [{ series: "standard-ssd", size: "E10", redundancy: "LRS", count: 3 }], "linux", {
      mode: "inter-region",
      gb: 5,
      destination: "East Asia",
    }),
    vm(region, "Virtual Machines: API tier", "App", "Standard_D4s_v5", 4, "ri-3", [{ series: "premium", size: "P20", redundancy: "LRS", count: 4 }]),
    vm(region, "Virtual Machines: background workers", "App", "Standard_D8s_v5", 6, "ri-3", []),
    vm(region, "Virtual Machines: Windows admin", "Ops", "Standard_E4s_v5", 2, "ri-1", [], "windows-ahb"),
    aks(region, "AKS: System pool", "Kubernetes", "Standard_D4s_v5", 3, "standard"),
    aks(region, "AKS: Shared application workers", "Kubernetes", "Standard_D8s_v5", 8, "standard", false),
    aks(region, "AKS: Elasticsearch data workers", "Kubernetes", "Standard_E8s_v5", 6, "standard", false, "E20"),
    aks(region, "AKS: Elasticsearch master", "Kubernetes", "Standard_E2s_v5", 3, "standard", false, "P10"),
    ...disks,
    { kind: "cassandra", role: "Azure Managed Instance for Apache Cassandra", group: "Data", region, sku: "Standard_D32s_v4", quantity: 5, hoursPerMonth: 730, disksPerNode: 2, diskGb: 1024 },
    { kind: "redis", role: "Azure Managed Redis B20", group: "Cache", region, tier: "Balanced", sku: "B20", quantity: 1, ha: true, model: "ri-3", riBilling: "monthly", hoursPerMonth: 730 },
    { kind: "redis", role: "Azure Managed Redis B10", group: "Cache", region, tier: "Balanced", sku: "B10", quantity: 2, ha: false, model: "payg", hoursPerMonth: 730 },
    { kind: "meter", role: "SQL Database GP 4 vCore", group: "Data", region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
    { kind: "storage", role: "Hot blob, 2 TB", group: "Storage", region, access: "Hot", redundancy: "LRS", gb: 2048 },
    { kind: "bandwidth", role: "Internet egress 2 TB", group: "Network", region, mode: "internet", gb: 2048 },
    exact(region, "Key Vault operations", "Security", "Key Vault", "Operations", "Security", { usage: 100, productName: "Key Vault", skuEquals: "Standard" }),
    exact(region, "Defender for Servers P2", "Security", "Microsoft Defender for Cloud", "Standard P2 Node", "Security", { productName: "Microsoft Defender for Servers", skuEquals: "Standard P2" }),
    exact(region, "Azure Bastion Standard", "Access", "Azure Bastion", "Standard Gateway", "Networking"),
    exact(region, "Log Analytics ingestion", "Operations", "Log Analytics", "Analytics Logs Data Ingestion", "Management and Governance", { usage: 600 }),
  ];
}

function vm(
  region: string,
  role: string,
  group: string,
  sku: string,
  quantity: number,
  model: string,
  disks: WorkDraft[],
  os = "linux",
  egress?: { mode: string; gb: number; destination: string },
): WorkDraft {
  return { kind: "vm", role, group, region, sku, quantity, os, model, riBilling: "monthly", hoursPerMonth: 730, disks, egress };
}

function aks(region: string, role: string, group: string, sku: string, nodes: number, tier: string, includeClusterFee = true, disk = "P20"): WorkDraft {
  return {
    kind: "aks",
    role,
    group,
    region,
    sku,
    nodes,
    clusters: 1,
    tier,
    includeClusterFee,
    os: "linux",
    model: "ri-3",
    riBilling: "monthly",
    hoursPerMonth: 730,
    osDisk: { series: disk.startsWith("E") ? "standard-ssd" : "premium", size: disk, redundancy: "LRS" },
  };
}

function disk(region: string, role: string, group: string, series: "premium" | "standard-ssd" | "standard-hdd", size: string, count: number): WorkDraft {
  return { kind: "disk", role, group, region, series, size, redundancy: "LRS", count, quantity: count };
}

type ExactOptions = {
  quantity?: number;
  usage?: number;
  hoursPerMonth?: number;
  productName?: string;
  productIncludes?: string;
  skuEquals?: string;
};

/** A meter matched by its exact price-list meter name, so the template always prices the same line. */
function exact(region: string, role: string, group: string, serviceName: string, meterName: string, serviceFamily: string, options: ExactOptions = {}): WorkDraft {
  return {
    kind: "meter",
    role,
    group,
    region,
    serviceName,
    meterName,
    serviceFamily,
    ...(options.productName ? { productName: options.productName } : {}),
    ...(options.productIncludes ? { productIncludes: options.productIncludes } : {}),
    ...(options.skuEquals ? { skuEquals: options.skuEquals } : {}),
    usage: options.usage ?? 1,
    quantity: options.quantity ?? 1,
    hoursPerMonth: options.hoursPerMonth ?? 730,
  };
}

/** Model tokens. Azure OpenAI and partner models are billed under Foundry Models; usage is in the meter's unit (1K or 1M tokens). */
function tokens(region: string, role: string, group: string, meterName: string, usage: number): WorkDraft {
  return exact(region, role, group, "Foundry Models", meterName, "AI + Machine Learning", { usage });
}

/** Cosmos DB provisioned throughput (in 100 RU/s blocks) and the data it stores. */
function cosmos(region: string, label: string, hundredsOfRu: number, gb: number): WorkDraft[] {
  const options = { productName: "Azure Cosmos DB", skuEquals: "RUs" };
  return [
    exact(region, `${label}, Cosmos DB ${hundredsOfRu * 100} RU/s`, "Data", "Azure Cosmos DB", "100 RU/s", "Databases", { ...options, quantity: hundredsOfRu }),
    exact(region, `${label}, Cosmos DB storage ${gb} GB`, "Data", "Azure Cosmos DB", "Data Stored", "Databases", { ...options, usage: gb }),
  ];
}

/** Log Analytics ingestion in GB a month; the first 5 GB are free. */
function logs(region: string, gb: number): WorkDraft {
  return exact(region, `Log Analytics ingestion (${gb} GB)`, "Operations", "Log Analytics", "Analytics Logs Data Ingestion", "Management and Governance", { usage: gb });
}

/** Standard Load Balancer rules are priced in the Global region. */
function loadBalancer(): WorkDraft {
  return exact("Global", "Standard load balancer", "Edge", "Load Balancer", "Standard Included LB Rules and Outbound Rules", "Networking", { skuEquals: "Standard" });
}

/** Application Gateway WAF v2: a fixed hourly charge plus capacity units. */
function wafGateway(region: string, capacityUnits = 10): WorkDraft[] {
  const options = { productName: "Application Gateway WAF v2", skuEquals: "Standard" };
  return [
    exact(region, "Application Gateway WAF v2", "Edge", "Application Gateway", "Standard Fixed Cost", "Networking", options),
    exact(region, `WAF v2 capacity units (${capacityUnits})`, "Edge", "Application Gateway", "Standard Capacity Units", "Networking", { ...options, quantity: capacityUnits }),
  ];
}
