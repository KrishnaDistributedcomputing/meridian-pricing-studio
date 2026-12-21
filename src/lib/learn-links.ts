/**
 * Microsoft Learn and Azure pages the product points to, in one place so links stay consistent
 * and can be checked together. Each entry says what the reader learns there.
 */
export type LearnLink = { href: string; title: string; what: string; source: "Microsoft Learn" | "Azure" };

const learn = (path: string, title: string, what: string): LearnLink => ({ href: `https://learn.microsoft.com/${path}`, title, what, source: "Microsoft Learn" });
const azure = (path: string, title: string, what: string): LearnLink => ({ href: `https://azure.microsoft.com/${path}`, title, what, source: "Azure" });

export const LEARN = {
  retailApi: learn("rest/api/cost-management/retail-prices/azure-retail-prices", "Azure Retail Prices API", "How to look up public rates by region and SKU."),
  calculatorGuide: learn("azure/cost-management-billing/costs/pricing-calculator", "Estimate costs with the Azure pricing calculator", "How to select an agreement and export an estimate."),
  reservations: learn("azure/cost-management-billing/reservations/save-compute-costs-reservations", "Azure reservations", "Commit to a size and region for 1 or 3 years."),
  savingsPlan: learn("azure/cost-management-billing/savings-plan/savings-plan-compute-overview", "Azure savings plan for compute", "Commit to an hourly spend that follows you across sizes and regions."),
  sizeFlexibility: learn("azure/virtual-machines/reserved-vm-instance-size-flexibility", "Instance size flexibility", "How one reservation covers other sizes in the same group."),
  reservationCharges: learn("azure/cost-management-billing/manage/understand-vm-reservation-charges", "How a reservation discount is applied", "Hour by hour, to matching running VMs."),
  reservationExchange: learn("azure/cost-management-billing/reservations/exchange-and-refund-azure-reservations", "Exchange and refund reservations", "Microsoft's current rules for changing or cancelling."),
  savingsPlanApply: learn("azure/cost-management-billing/savings-plan/how-saving-plan-discount-is-applied", "How a savings plan discount is applied", "Hourly, to the eligible usage that saves the most."),
  decide: learn("azure/cost-management-billing/savings-plan/decide-between-savings-plan-reservation", "Choose a reservation or a savings plan", "Microsoft's guidance on picking between the two."),
  spot: learn("azure/virtual-machines/spot-vms", "Azure Spot Virtual Machines", "Spare capacity at a deep discount that Azure can take back."),
  capacityReservation: learn("azure/virtual-machines/capacity-reservation-overview", "On-demand capacity reservation", "Guarantee VM capacity in a region, with or without a term."),
  hybridBenefit: learn("azure/virtual-machines/windows/hybrid-use-benefit-licensing", "Azure Hybrid Benefit for Windows Server", "Bring licences you own and stop paying for them in the meter."),
  devTest: azure("pricing/offers/dev-test/", "Azure Dev/Test pricing", "Discounted rates for non-production subscriptions."),
  constrained: learn("azure/virtual-machines/constrained-vcpu", "Constrained vCPU sizes", "Same memory, fewer active cores, lower licence cost."),
  burstable: learn("azure/virtual-machines/sizes-b-series-burstable", "B-series burstable sizes", "Sizes that bank CPU credits while idle."),
  disks: learn("azure/virtual-machines/disks-types", "Managed disk types", "HDD, SSD, Premium SSD v2 and Ultra, and what each bills for."),
  bandwidth: azure("pricing/details/bandwidth/", "Bandwidth pricing", "Internet egress and data transfer between regions."),
  peering: learn("azure/virtual-network/virtual-network-peering-overview", "Virtual network peering", "Connecting virtual networks, billed per GB each way."),
  nat: learn("azure/nat-gateway/nat-overview", "Azure NAT Gateway", "Outbound internet for a subnet: hourly plus data processed."),
  loadBalancer: learn("azure/load-balancer/load-balancer-overview", "Azure Load Balancer", "Layer-4 load balancing: rules and data processed."),
  appGateway: learn("azure/application-gateway/overview", "Azure Application Gateway", "Layer-7 load balancing and WAF: hours and capacity units."),
  privateEndpoint: learn("azure/private-link/private-endpoint-overview", "Private endpoints", "Private IPs for PaaS services: hourly per endpoint plus data."),
  mca: learn("azure/cost-management-billing/understand/mca-overview", "Microsoft Customer Agreement", "How negotiated agreements and billing accounts work."),
  supportPlans: azure("support/plans/", "Azure support plans", "Developer, Standard and Professional Direct, and their fees."),
  costManagement: learn("azure/cost-management-billing/costs/overview-cost-management", "Microsoft Cost Management", "See, allocate and act on what you actually spend."),
  finops: learn("cloud-computing/finops/overview", "FinOps on Microsoft Cloud", "The practice of managing cloud cost as a team."),
  wafCost: learn("azure/well-architected/cost-optimization/", "Well-Architected cost optimization", "Design principles for workloads that cost what they should."),
  training: learn("training/modules/describe-cost-management-azure/", "Training: Describe cost management in Azure", "A short free module covering the basics, with a knowledge check."),
  aiCosts: learn("azure/foundry/concepts/manage-costs", "Plan and manage costs for Microsoft Foundry", "How AI models bill, and how to watch and cap the spend."),
  aiBatch: learn("azure/foundry/openai/how-to/batch", "Azure OpenAI Batch", "Compare regional Batch rates for work that can wait for the 24-hour processing target."),
  aiCaching: learn("azure/foundry/openai/how-to/prompt-caching", "Prompt caching", "Repeated prompt prefixes bill at a lower cached-input rate."),
  aiProvisioned: learn("azure/foundry/openai/concepts/provisioned-throughput", "Provisioned throughput", "Reserved model capacity (PTU) for steady, high-volume use."),
  aiQuota: learn("azure/foundry/openai/how-to/quota", "Azure OpenAI quota", "Tokens-per-minute limits per deployment, to cap what an app can spend."),
  aiMonitor: learn("azure/foundry-classic/openai/how-to/monitor-openai", "Monitor Azure OpenAI", "Token and request metrics per deployment in Azure Monitor."),
  calculator: azure("pricing/calculator/", "Azure pricing calculator", "Microsoft's own estimator, for a second opinion."),
} satisfies Record<string, LearnLink>;

/** The order to read them in, from first principles to running a practice. */
export const LEARNING_PATH: { step: string; links: LearnLink[] }[] = [
  { step: "Start with the basics", links: [LEARN.training, LEARN.retailApi] },
  { step: "Pay less for steady work", links: [LEARN.reservations, LEARN.savingsPlan, LEARN.decide, LEARN.hybridBenefit] },
  { step: "Plan for capacity", links: [LEARN.capacityReservation, LEARN.spot] },
  { step: "Run it as a practice", links: [LEARN.costManagement, LEARN.finops, LEARN.wafCost] },
];
