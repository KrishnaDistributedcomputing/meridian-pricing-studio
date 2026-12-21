// Planning evidence only. A published price or region pair never proves that a
// tenant has enabled the feature. Recheck these tables when rolling out Fabric.
// Reviewed 2026-12-21 against the public cloud lists below.
// https://learn.microsoft.com/en-us/fabric/admin/region-availability
// https://learn.microsoft.com/en-us/azure/reliability/regions-paired
// https://learn.microsoft.com/en-us/fabric/security/reliability-fabric
const fullWorkloads = new Set([
  "brazilsouth", "canadacentral", "canadaeast", "mexicocentral", "centralus", "eastus", "eastus2",
  "northcentralus", "southcentralus", "westus", "westus2", "westus3",
  "northeurope", "westeurope", "francecentral", "germanywestcentral", "italynorth", "norwayeast",
  "polandcentral", "spaincentral", "swedencentral", "switzerlandnorth", "switzerlandwest", "uksouth", "ukwest",
  "uaenorth", "southafricanorth", "eastasia", "southeastasia", "australiaeast", "australiasoutheast",
  "centralindia", "southindia", "indonesiacentral", "israelcentral", "japaneast", "japanwest", "koreacentral",
  "malaysiawest", "newzealandnorth", "taiwannorth", "taiwannorthwest",
]);
const powerBiOnly = new Set([
  "chilecentral", "austriaeast", "belgiumcentral", "denmarkeast", "francesouth", "germanynorth",
  "norwaywest", "qatarcentral", "uaecentral", "southafricawest", "westindia", "koreasouth",
]);
// The Fabric table calls out "Observability in Fabric" separately even in
// regions with full workload coverage. Check that feature before proposing a
// Monitoring Item and its Activator-based alerts.
const noObservability = new Set([
  "canadacentral", "eastus", "northeurope", "germanywestcentral", "taiwannorth", "taiwannorthwest",
]);

const pairs = new Map<string, string>();
for (const [a, b] of [
  ["australiacentral", "australiacentral2"], ["australiaeast", "australiasoutheast"],
  ["canadacentral", "canadaeast"], ["centralindia", "southindia"], ["centralus", "eastus2"],
  ["eastasia", "southeastasia"], ["eastus", "westus"], ["francecentral", "francesouth"],
  ["germanynorth", "germanywestcentral"], ["japaneast", "japanwest"], ["koreacentral", "koreasouth"],
  ["northcentralus", "southcentralus"], ["northeurope", "westeurope"], ["norwayeast", "norwaywest"],
  ["southafricanorth", "southafricawest"], ["switzerlandnorth", "switzerlandwest"],
  ["uaecentral", "uaenorth"], ["uksouth", "ukwest"], ["westcentralus", "westus2"],
]) {
  pairs.set(a, b);
  pairs.set(b, a);
}
// Some Azure pairings are one-way. Never infer a reverse target.
for (const [from, to] of [
  ["brazilsouth", "southcentralus"], ["brazilsoutheast", "brazilsouth"], ["indiasouthcentral", "centralindia"],
  ["southeastasia3", "malaysiawest"], ["swedencentral", "swedensouth"], ["taiwannorth", "taiwannorthwest"],
  ["westindia", "southindia"], ["westus3", "eastus"],
]) pairs.set(from, to);

export function fabricRegionReview(region: string) {
  const pair = pairs.get(region);
  const available = fullWorkloads.has(region);
  return {
    workloads: available ? "full" : powerBiOnly.has(region) ? "power-bi-only" : "unlisted",
    monitoring: available && !noObservability.has(region) ? "verify" : "unavailable",
    pair,
    pairedWorkloads: available && !!pair && fullWorkloads.has(pair),
  } as const;
}
