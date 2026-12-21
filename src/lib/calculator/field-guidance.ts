import type { Draft } from "../calculator-builder";

type Guidance = {
  help: string;
  example: string;
  presets?: readonly (number | { value: number; label: string })[];
};

const hours = [
  { value: 80, label: "80 h · 4 h × 20 days" },
  { value: 160, label: "160 h · 8 h × 20 days" },
  { value: 176, label: "176 h · 8 h × 22 days" },
  { value: 220, label: "220 h · 10 h × 22 days" },
  { value: 360, label: "360 h · 12 h × 30 days" },
  { value: 730, label: "730 h · average full month" },
  { value: 744, label: "744 h · 31 full days" },
];
const operations = [0, 1000, 10000, 50000, 100000, 500000, 1000000, 10000000, 100000000];
export const copies = [1, 2, 3, 4, 5, 10, 20, 50, 100];
const common: Record<string, Guidance> = {
  hours: {
    help: "Enter the billed hours for one resource. Include idle time while capacity is allocated.",
    example: "Two instances at 730 hours each use 1,460 hours. Enter 730 here.", presets: hours,
  },
  plan: {
    help: "Record the purchase option for the guide. The comparison prices available terms separately.",
    example: "Use pay as you go for a short pilot. Compare a one-year reservation for steady use.",
  },
  payment: {
    help: "Record when you pay for the term. The comparison always shows a monthly equivalent.",
    example: "A 1,200 upfront payment over 12 months averages 100 per month.",
  },
  osDisk: {
    help: "Include one locally redundant disk per machine, or add it as a separate disk line.",
    example: "Choose P10 for one 128 GiB Premium SSD per machine. Count each disk only once.",
  },
  license: {
    help: "Use Azure Hybrid Benefit only if your existing licences qualify for this workload.",
    example: "Choose License included if you need Azure to supply the licence.",
  },
};

const specific: Record<string, Record<string, Guidance>> = {
  vm: {
    sku: { help: "Choose the CPU and memory for each VM. Filter by size or hardware.", example: "Search D4s and select D4s_v5 for 4 vCPUs and 16 GiB of memory." },
    os: { help: "Match the operating system to the image you will deploy.", example: "Windows Server shows a licensing choice. Choose Linux for an Ubuntu VM." },
  },
  disk: {
    sku: { help: "Choose a disk type and provisioned capacity. You pay for the selected size.", example: "P10 gives 128 GiB of Premium SSD even if only 80 GiB is used." },
    replicas: { help: "LRS keeps copies in one location. ZRS distributes copies across zones where supported.", example: "Choose LRS for a Standard HDD. Use a supported SSD for ZRS." },
    operations: {
      help: "Enter monthly transactions for one Standard disk. Premium SSD includes standard operations.",
      example: "10,000 billable transactions a day for 30 days means 300,000 per disk.", presets: [...operations, 300000].sort((a,b) => a-b),
    },
  },
  sql: {
    sku: { help: "Choose the number of provisioned virtual CPU cores for one General Purpose database.", example: "GP_Gen5_4 means four vCores per database." },
    storage: { help: "Enter the data storage allocated to one database in GB.", example: "Three databases with 128 GB each need 384 GB total. Enter 128.", presets: [32, 64, 128, 256, 512, 768, 1024] },
    zone: { help: "Use zone redundancy to spread replicas across availability zones within the region.", example: "Choose Yes to include the zone redundancy meter and corresponding storage rate." },
  },
  blob: {
    sku: { help: "LRS is local, ZRS spans zones and GRS copies to another region. RA-GRS adds read access there.", example: "Select Standard_ZRS for copies across zones. Archive requires another option." },
    tier: { help: "Match storage to how often you read data. Check retrieval fees separately.", example: "Use Hot for frequently read files or Cool for less active data." },
    capacity: { help: "Enter the average GB stored in one account during the month.", example: "Two accounts averaging 1,000 GB each mean 2,000 GB total. Enter 1,000.", presets: [10, 100, 250, 500, 1000, 5000, 10000, 50000, 100000] },
    reads: { help: "Count read operations on one account. Meridian converts them to the meter’s billing units.", example: "1,000 file reads per day for 30 days means 30,000 reads.", presets: operations },
    writes: { help: "Count billable write operations on one account, including updates.", example: "500 objects written twice each means 1,000 writes.", presets: operations },
  },
  aks: {
    sku: { help: "Choose a VM size for each Linux worker in the cluster.", example: "Search D4s and select D4s_v5. Three nodes give 12 vCPUs before overhead." },
    tier: { help: "Select the cluster management tier. Worker VMs and disks are costed separately.", example: "Use Standard for the uptime SLA or Premium for long-term support." },
    nodes: { help: "Count worker VMs in one cluster. Use a representative size for autoscaling.", example: "Two clusters with three nodes each use six VMs. Enter 3 here.", presets: [1, 2, 3, 4, 5, 6, 10, 20, 50, 100] },
    hours: { help: "Hours each node and the control plane run per month. Enter the schedule once.", example: "Three nodes at 730 hours use 2,190 node-hours plus 730 control-plane hours.", presets: hours },
  },
  app: {
    sku: { help: "Choose the plan tier and capacity of one worker. B is Basic, S is Standard and P is Premium.", example: "P1v3 with quantity 2 prices two Premium v3 workers." },
    os: { help: "Select the platform that runs the apps on this plan.", example: "Choose Linux for a Linux container or Windows for a Windows app." },
  },
  monitor: {
    sku: { help: "This calculator uses the consumption meter for Analytics Logs.", example: "PerGB2018 prices log volume by the gigabyte." },
    daily: { help: "Use the average GB ingested per day by one workspace.", example: "150 GB over 30 days is 5 GB per day.", presets: [0.1, 0.5, 1, 5, 10, 25, 50, 100, 500, 1000] },
    days: { help: "Count the days each workspace receives logs during the month.", example: "Use 22 days for weekday-only ingestion in a month with 22 weekdays.", presets: [1, 5, 7, 14, 20, 22, 28, 29, 30, 31] },
    retention: { help: "Enter the total days to keep Analytics Logs. This estimate includes the first 31 days.", example: "90 days of retention adds 59 days beyond the included period.", presets: [31, 60, 90, 120, 180, 365, 730] },
  },
  network: {
    sku: { help: "Choose the destination type for data leaving the selected source region.", example: "Use Internet egress for downloads or Inter-region transfer for a second Azure region." },
    destination: { help: "Choose the receiving Azure region. Model return traffic separately.", example: "For a copy from Canada Central to Canada East, select Canada East." },
    traffic: { help: "Enter monthly outbound GB for one path. Meridian combines matching traffic for volume tiers.", example: "Two paths at 100 GB each send 200 GB total. Enter 100.", presets: [1, 10, 50, 100, 250, 500, 1000, 5000, 10000, 50000] },
  },
  catalog: {
    service: { help: "Match Microsoft’s exact service name. Selecting a search result fills the meter fields together.", example: "Key Vault is the service for a vault operations charge." },
    sku: { help: "Use the SKU returned by the selected retail meter.", example: "A Key Vault operations row can use the Standard SKU." },
    product: { help: "Copy the product name from the same meter row as the SKU.", example: "For a Key Vault operations meter, the product can also be Key Vault." },
    meter: { help: "Use the exact name of the billable activity from that price row.", example: "Operations is a Key Vault meter name." },
    unit: { help: "Keep the unit exactly as published. Some meters group many operations into one unit.", example: "A 10K billing unit covers 10,000 operations." },
    usage: { help: "Enter the number of published billing units one resource consumes each month.", example: "30,000 operations on a 10K meter use 3 units. Enter 3.", presets: [0.1, 0.5, 1, 2, 3, 10, 100, 730, 1000, 10000] },
  },
};

const quantities: Record<string, string> = {
  vm: "Enter 2 for two matching VMs with the same schedule.",
  disk: "Enter 6 for three VMs with two identical data disks each.",
  sql: "Enter 3 for three databases with the same size and storage.",
  blob: "Enter 2 for two accounts with the same capacity and request counts.",
  aks: "Enter 2 for two clusters. Nodes per cluster is a separate count.",
  app: "Enter 2 for two workers even if they host five apps.",
  monitor: "Enter 2 for two workspaces with the same daily ingestion.",
  network: "Enter 2 for two paths with the same endpoints and volume.",
  catalog: "Enter 2 for two vaults if each uses the quantity of billing units shown above.",
};

export function calculatorGuidance({ service, values }: Draft, field: string): Guidance {
  if (field === "quantity") return {
    help: "Count identical resources. Add another line for a different configuration.",
    example: quantities[service.id], presets: copies,
  };
  if (service.id === "disk" && field === "operations" && values.sku.startsWith("P")) return {
    help: "Standard operations are included for this Premium SSD. Changing the count adds no transaction charge.",
    example: "Leave 0 for a P10. Price on-demand bursting separately.", presets: operations,
  };
  return specific[service.id]?.[field] ?? common[field];
}
