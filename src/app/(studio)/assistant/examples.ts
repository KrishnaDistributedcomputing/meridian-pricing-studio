/** Shared by the public MCP examples and the signed-in planner. Only these
 * fixed IDs belong in links. Never put customer requests or IDs in URLs. */
export type PlanningExample = {
  id: string; label: string; prompt: string; hint: string; followUp: string;
  region: string; secondaryRegion?: string; currency: string;
  quantities: Readonly<Record<string, number>>; rtoMinutes: number; rpoMinutes: number;
};

export const planningExamples: readonly PlanningExample[] = [
  {
    id: "expressroute", label: "ExpressRoute",
    region: "eastus", currency: "USD", quantities: { circuits: 2 }, rtoMinutes: 120, rpoMinutes: 15,
    prompt: "Draft a production deployment plan for ExpressRoute in East US in USD with 2 circuits. Use RTO 120 minutes and RPO 15 minutes. Trace both paths and flag missing carrier quotes.",
    hint: "Check the Azure subtotal and which carrier quotes are missing. Use Adjust fields & compare to enter a quote for each circuit.",
    followUp: "Use one circuit and 1.5 TB outbound.",
  },
  {
    id: "avd", label: "Azure Virtual Desktop",
    region: "canadacentral", currency: "CAD", quantities: { sessionHosts: 20, profileGB: 2000 }, rtoMinutes: 240, rpoMinutes: 30,
    prompt: "Draft a production deployment plan for Azure Virtual Desktop in Canada Central in CAD with 20 session hosts and 2,000 GB of profile storage. Use RTO 240 minutes and RPO 30 minutes. Trace sign-in and FSLogix access.",
    hint: "Size the pool in session hosts. Check user concurrency, profile storage and licence eligibility before using the estimate.",
    followUp: "Use 12 session hosts and 1,500 GB of profile storage.",
  },
  {
    id: "serverless-api", label: "Serverless API",
    region: "eastus", currency: "USD", quantities: { callsMillions: 5 }, rtoMinutes: 60, rpoMinutes: 15,
    prompt: "Draft a production deployment plan for a serverless API in East US in USD with 5 million API calls per month. Use RTO 60 minutes and RPO 15 minutes. Trace each request through to storage.",
    hint: "Enter monthly calls in millions. Review the assumed events per call, peak throughput and log volume separately.",
    followUp: "Use 12 million API calls per month and 30 GB of logs.",
  },
  {
    id: "aks-prod", label: "Production AKS",
    region: "westeurope", currency: "EUR", quantities: { aksAppNodes: 6, egressGB: 2000 }, rtoMinutes: 60, rpoMinutes: 15,
    prompt: "Draft a deployment plan for production AKS in West Europe in EUR with 6 application nodes and 2,000 GB of egress. Use RTO 60 minutes and RPO 15 minutes. Check upgrade capacity.",
    hint: "Application nodes and system nodes are separate pools. Check persistent disks and outbound traffic alongside the node count.",
    followUp: "Use 8 application nodes and 8 P30 persistent volumes.",
  },
  {
    id: "ai-rag", label: "Enterprise AI retrieval (RAG)",
    region: "canadacentral", secondaryRegion: "eastus", currency: "CAD", quantities: { orchestrationVMs: 3, documentTB: 4 }, rtoMinutes: 120, rpoMinutes: 30,
    prompt: "Draft a production deployment plan for enterprise RAG in CAD with primary in Canada Central and secondary in East US. Use 3 orchestration VMs and 4 TB of document storage. Use RTO 120 minutes and RPO 30 minutes. Check where inference runs.",
    hint: "Check the region on each inference, orchestration and storage line before approving how documents are processed.",
    followUp: "Use 2 T4 inference VMs and 6 TB of document storage.",
  },
  {
    id: "canada-dr", label: "Warm standby in Canada",
    region: "canadacentral", secondaryRegion: "canadaeast", currency: "CAD",
    quantities: { primaryServers: 4, standbyServers: 2, replicationGB: 1000 }, rtoMinutes: 60, rpoMinutes: 15,
    prompt: "Draft a production deployment plan for warm standby in CAD with primary in Canada Central and secondary in Canada East. Use 4 primary servers, 2 standby servers and 1,000 GB of replication traffic. Set RTO to 60 minutes and RPO to 15 minutes. Include failover and failback tests.",
    hint: "Check both regions and the billable replication volume. Treat recovery targets as goals to verify in a failover drill.",
    followUp: "Use 4 standby servers and set RTO to 30 minutes.",
  },
];
