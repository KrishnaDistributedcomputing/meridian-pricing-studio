import zoneSnapshot from "./zones.json";

export type AzureRegion = {
  id: string;
  name: string;
  geography: "North America" | "Europe" | "Asia Pacific" | "Middle East & Africa" | "South America" | "Global";
  featured?: boolean;
  /** A price entry is not proof of subscription access, capacity or service availability. */
  access?: "restricted" | "preview";
  /** Published count. Confirm zone support for the subscription and chosen service. */
  zones?: number;
};

// Public cloud rows and restricted recovery pairs, checked 2026-12-20.
// https://learn.microsoft.com/en-us/azure/reliability/regions-list
// https://learn.microsoft.com/en-us/azure/reliability/regions-paired
// Both paired-only locations (Sweden South and Taiwan Northwest) have their
// own Azure Retail Prices armRegionName. Global is a separate billing scope.
export const REGIONS: AzureRegion[] = [
  { id: "canadacentral", name: "Canada Central", geography: "North America", featured: true, zones: 3 },
  { id: "canadaeast", name: "Canada East", geography: "North America", featured: true },
  { id: "eastus", name: "East US", geography: "North America", featured: true, zones: 3 },
  { id: "eastus2", name: "East US 2", geography: "North America", zones: 4 },
  { id: "centralus", name: "Central US", geography: "North America", zones: 3 },
  { id: "northcentralus", name: "North Central US", geography: "North America", zones: 3 },
  { id: "southcentralus", name: "South Central US", geography: "North America", zones: 3 },
  { id: "westcentralus", name: "West Central US", geography: "North America" },
  { id: "westus", name: "West US", geography: "North America" },
  { id: "westus2", name: "West US 2", geography: "North America", zones: 3 },
  { id: "westus3", name: "West US 3", geography: "North America", zones: 3 },
  { id: "mexicocentral", name: "Mexico Central", geography: "North America", zones: 3 },
  { id: "brazilsouth", name: "Brazil South", geography: "South America", zones: 3 },
  { id: "brazilsoutheast", name: "Brazil Southeast", geography: "South America", access: "restricted" },
  { id: "chilecentral", name: "Chile Central", geography: "South America", zones: 3 },
  { id: "northeurope", name: "North Europe", geography: "Europe", zones: 3 },
  { id: "westeurope", name: "West Europe", geography: "Europe", zones: 3 },
  { id: "uksouth", name: "UK South", geography: "Europe", zones: 3 },
  { id: "ukwest", name: "UK West", geography: "Europe" },
  { id: "francecentral", name: "France Central", geography: "Europe", zones: 3 },
  { id: "francesouth", name: "France South", geography: "Europe", access: "restricted" },
  { id: "germanywestcentral", name: "Germany West Central", geography: "Europe", zones: 3 },
  { id: "germanynorth", name: "Germany North", geography: "Europe", access: "restricted" },
  { id: "norwayeast", name: "Norway East", geography: "Europe", zones: 3 },
  { id: "norwaywest", name: "Norway West", geography: "Europe", access: "restricted" },
  { id: "switzerlandnorth", name: "Switzerland North", geography: "Europe", zones: 3 },
  { id: "switzerlandwest", name: "Switzerland West", geography: "Europe", access: "restricted" },
  { id: "swedencentral", name: "Sweden Central", geography: "Europe", zones: 3 },
  { id: "swedensouth", name: "Sweden South", geography: "Europe", access: "restricted" },
  { id: "denmarkeast", name: "Denmark East", geography: "Europe", zones: 3 },
  { id: "polandcentral", name: "Poland Central", geography: "Europe", zones: 3 },
  { id: "italynorth", name: "Italy North", geography: "Europe", zones: 3 },
  { id: "spaincentral", name: "Spain Central", geography: "Europe", zones: 3 },
  { id: "austriaeast", name: "Austria East", geography: "Europe", zones: 3 },
  { id: "belgiumcentral", name: "Belgium Central", geography: "Europe", zones: 3 },
  { id: "eastasia", name: "East Asia", geography: "Asia Pacific", zones: 3 },
  { id: "southeastasia", name: "Southeast Asia", geography: "Asia Pacific", zones: 3 },
  { id: "australiaeast", name: "Australia East", geography: "Asia Pacific", zones: 3 },
  { id: "australiasoutheast", name: "Australia Southeast", geography: "Asia Pacific" },
  { id: "australiacentral", name: "Australia Central", geography: "Asia Pacific" },
  { id: "australiacentral2", name: "Australia Central 2", geography: "Asia Pacific", access: "restricted" },
  { id: "japaneast", name: "Japan East", geography: "Asia Pacific", zones: 3 },
  { id: "japanwest", name: "Japan West", geography: "Asia Pacific", zones: 3 },
  { id: "koreacentral", name: "Korea Central", geography: "Asia Pacific", zones: 3 },
  { id: "koreasouth", name: "Korea South", geography: "Asia Pacific" },
  { id: "centralindia", name: "Central India", geography: "Asia Pacific", zones: 3 },
  { id: "southindia", name: "South India", geography: "Asia Pacific" },
  { id: "westindia", name: "West India", geography: "Asia Pacific" },
  { id: "indiasouthcentral", name: "India South Central", geography: "Asia Pacific", zones: 3 },
  { id: "indonesiacentral", name: "Indonesia Central", geography: "Asia Pacific", zones: 3 },
  { id: "malaysiawest", name: "Malaysia West", geography: "Asia Pacific", zones: 3 },
  { id: "southeastasia3", name: "Southeast Asia 3", geography: "Asia Pacific", zones: 3, access: "preview" },
  { id: "newzealandnorth", name: "New Zealand North", geography: "Asia Pacific", zones: 3 },
  { id: "taiwannorth", name: "Taiwan North", geography: "Asia Pacific", zones: 3 },
  { id: "taiwannorthwest", name: "Taiwan Northwest", geography: "Asia Pacific", access: "restricted" },
  { id: "uaenorth", name: "UAE North", geography: "Middle East & Africa", zones: 3 },
  { id: "uaecentral", name: "UAE Central", geography: "Middle East & Africa", access: "restricted" },
  { id: "qatarcentral", name: "Qatar Central", geography: "Middle East & Africa", zones: 3 },
  { id: "saudiarabiaeast", name: "Saudi Arabia East", geography: "Middle East & Africa", zones: 3, access: "preview" },
  { id: "israelcentral", name: "Israel Central", geography: "Middle East & Africa", zones: 3 },
  { id: "southafricanorth", name: "South Africa North", geography: "Middle East & Africa", zones: 3 },
  { id: "southafricawest", name: "South Africa West", geography: "Middle East & Africa", access: "restricted" },
  { id: "global", name: "Global", geography: "Global" },
];

const BY_ID = new Map(REGIONS.map((region) => [region.id, region]));

export function regionById(id: string): AzureRegion {
  return (
    BY_ID.get(id) ?? {
      id,
      name: titleFromId(id),
      geography: "Global",
    }
  );
}

export function regionLabel(id: string): string {
  if (/^zone[1-4]$/.test(id)) return "Zone " + id.slice(-1);
  return regionById(id).name;
}

export function regionsByGeography(): { geography: AzureRegion["geography"]; regions: AzureRegion[] }[] {
  const order: AzureRegion["geography"][] = [
    "North America",
    "Europe",
    "Asia Pacific",
    "Middle East & Africa",
    "South America",
    "Global",
  ];
  return order.map((geography) => ({
    geography,
    regions: REGIONS.filter((region) => region.geography === geography),
  }));
}

function titleFromId(id: string): string {
  return id.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

type ZoneRecord = { displayName: string; zones: number[]; physical: Record<string, string> };
const ZONES = (zoneSnapshot as { generatedAt: string | null; regions: Record<string, ZoneRecord> });

/** When the zone snapshot was pulled from Azure, or null while only the built-in list is used. */
export const ZONES_GENERATED_AT: string | null = ZONES.generatedAt;

/**
 * Availability zones of a region. Uses the snapshot from scripts/sync-zones.mjs when it has been
 * pulled (logical zones and the physical zone each maps to for the syncing subscription), and the
 * built-in list otherwise.
 */
export function regionZones(regionId: string): { zones: number[]; physical: Record<string, string> } {
  const pulled = ZONES.regions[regionId];
  if (pulled) return { zones: pulled.zones, physical: pulled.physical };
  if (Object.keys(ZONES.regions).length) return { zones: [], physical: {} };
  const count = REGIONS.find((region) => region.id === regionId)?.zones ?? 0;
  return { zones: Array.from({ length: count }, (_, index) => index + 1), physical: {} };
}
