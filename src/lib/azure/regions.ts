import zoneSnapshot from "./zones.json";

export type AzureRegion = {
  id: string;
  name: string;
  geography: "North America" | "Europe" | "Asia Pacific" | "Middle East & Africa" | "South America" | "Global";
  featured?: boolean;
  /** The region has availability zones (three isolated datacenter groups). */
  zones?: boolean;
};

export const REGIONS: AzureRegion[] = [
  { id: "canadacentral", name: "Canada Central", geography: "North America", featured: true, zones: true },
  { id: "canadaeast", name: "Canada East", geography: "North America", featured: true },
  { id: "eastus", name: "East US", geography: "North America", featured: true, zones: true },
  { id: "eastus2", name: "East US 2", geography: "North America", zones: true },
  { id: "centralus", name: "Central US", geography: "North America", zones: true },
  { id: "northcentralus", name: "North Central US", geography: "North America" },
  { id: "southcentralus", name: "South Central US", geography: "North America", zones: true },
  { id: "westcentralus", name: "West Central US", geography: "North America" },
  { id: "westus", name: "West US", geography: "North America" },
  { id: "westus2", name: "West US 2", geography: "North America", zones: true },
  { id: "westus3", name: "West US 3", geography: "North America", zones: true },
  { id: "mexicocentral", name: "Mexico Central", geography: "North America", zones: true },
  { id: "brazilsouth", name: "Brazil South", geography: "South America", zones: true },
  { id: "brazilsoutheast", name: "Brazil Southeast", geography: "South America" },
  { id: "northeurope", name: "North Europe", geography: "Europe", zones: true },
  { id: "westeurope", name: "West Europe", geography: "Europe", zones: true },
  { id: "uksouth", name: "UK South", geography: "Europe", zones: true },
  { id: "ukwest", name: "UK West", geography: "Europe" },
  { id: "francecentral", name: "France Central", geography: "Europe", zones: true },
  { id: "francesouth", name: "France South", geography: "Europe" },
  { id: "germanywestcentral", name: "Germany West Central", geography: "Europe", zones: true },
  { id: "germanynorth", name: "Germany North", geography: "Europe" },
  { id: "norwayeast", name: "Norway East", geography: "Europe", zones: true },
  { id: "norwaywest", name: "Norway West", geography: "Europe" },
  { id: "switzerlandnorth", name: "Switzerland North", geography: "Europe", zones: true },
  { id: "switzerlandwest", name: "Switzerland West", geography: "Europe" },
  { id: "swedencentral", name: "Sweden Central", geography: "Europe", zones: true },
  { id: "polandcentral", name: "Poland Central", geography: "Europe", zones: true },
  { id: "italynorth", name: "Italy North", geography: "Europe", zones: true },
  { id: "spaincentral", name: "Spain Central", geography: "Europe", zones: true },
  { id: "austriaeast", name: "Austria East", geography: "Europe", zones: true },
  { id: "belgiumcentral", name: "Belgium Central", geography: "Europe", zones: true },
  { id: "eastasia", name: "East Asia", geography: "Asia Pacific", zones: true },
  { id: "southeastasia", name: "Southeast Asia", geography: "Asia Pacific", zones: true },
  { id: "australiaeast", name: "Australia East", geography: "Asia Pacific", zones: true },
  { id: "australiasoutheast", name: "Australia Southeast", geography: "Asia Pacific" },
  { id: "australiacentral", name: "Australia Central", geography: "Asia Pacific" },
  { id: "japaneast", name: "Japan East", geography: "Asia Pacific", zones: true },
  { id: "japanwest", name: "Japan West", geography: "Asia Pacific", zones: true },
  { id: "koreacentral", name: "Korea Central", geography: "Asia Pacific", zones: true },
  { id: "koreasouth", name: "Korea South", geography: "Asia Pacific" },
  { id: "centralindia", name: "Central India", geography: "Asia Pacific", zones: true },
  { id: "southindia", name: "South India", geography: "Asia Pacific" },
  { id: "westindia", name: "West India", geography: "Asia Pacific" },
  { id: "indonesiacentral", name: "Indonesia Central", geography: "Asia Pacific", zones: true },
  { id: "malaysiawest", name: "Malaysia West", geography: "Asia Pacific", zones: true },
  { id: "newzealandnorth", name: "New Zealand North", geography: "Asia Pacific", zones: true },
  { id: "uaenorth", name: "UAE North", geography: "Middle East & Africa", zones: true },
  { id: "uaecentral", name: "UAE Central", geography: "Middle East & Africa" },
  { id: "qatarcentral", name: "Qatar Central", geography: "Middle East & Africa", zones: true },
  { id: "israelcentral", name: "Israel Central", geography: "Middle East & Africa", zones: true },
  { id: "southafricanorth", name: "South Africa North", geography: "Middle East & Africa", zones: true },
  { id: "southafricawest", name: "South Africa West", geography: "Middle East & Africa" },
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
  return REGIONS.some((region) => region.id === regionId && region.zones) ? { zones: [1, 2, 3], physical: {} } : { zones: [], physical: {} };
}
