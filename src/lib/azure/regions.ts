export type AzureRegion = {
  id: string;
  name: string;
  geography: "North America" | "Europe" | "Asia Pacific" | "Middle East & Africa" | "South America" | "Global";
  featured?: boolean;
};

export const REGIONS: AzureRegion[] = [
  { id: "canadacentral", name: "Canada Central", geography: "North America", featured: true },
  { id: "canadaeast", name: "Canada East", geography: "North America", featured: true },
  { id: "eastus", name: "East US", geography: "North America", featured: true },
  { id: "eastus2", name: "East US 2", geography: "North America" },
  { id: "centralus", name: "Central US", geography: "North America" },
  { id: "northcentralus", name: "North Central US", geography: "North America" },
  { id: "southcentralus", name: "South Central US", geography: "North America" },
  { id: "westcentralus", name: "West Central US", geography: "North America" },
  { id: "westus", name: "West US", geography: "North America" },
  { id: "westus2", name: "West US 2", geography: "North America" },
  { id: "westus3", name: "West US 3", geography: "North America" },
  { id: "mexicocentral", name: "Mexico Central", geography: "North America" },
  { id: "brazilsouth", name: "Brazil South", geography: "South America" },
  { id: "brazilsoutheast", name: "Brazil Southeast", geography: "South America" },
  { id: "northeurope", name: "North Europe", geography: "Europe" },
  { id: "westeurope", name: "West Europe", geography: "Europe" },
  { id: "uksouth", name: "UK South", geography: "Europe" },
  { id: "ukwest", name: "UK West", geography: "Europe" },
  { id: "francecentral", name: "France Central", geography: "Europe" },
  { id: "francesouth", name: "France South", geography: "Europe" },
  { id: "germanywestcentral", name: "Germany West Central", geography: "Europe" },
  { id: "germanynorth", name: "Germany North", geography: "Europe" },
  { id: "norwayeast", name: "Norway East", geography: "Europe" },
  { id: "norwaywest", name: "Norway West", geography: "Europe" },
  { id: "switzerlandnorth", name: "Switzerland North", geography: "Europe" },
  { id: "switzerlandwest", name: "Switzerland West", geography: "Europe" },
  { id: "swedencentral", name: "Sweden Central", geography: "Europe" },
  { id: "polandcentral", name: "Poland Central", geography: "Europe" },
  { id: "italynorth", name: "Italy North", geography: "Europe" },
  { id: "spaincentral", name: "Spain Central", geography: "Europe" },
  { id: "austriaeast", name: "Austria East", geography: "Europe" },
  { id: "belgiumcentral", name: "Belgium Central", geography: "Europe" },
  { id: "eastasia", name: "East Asia", geography: "Asia Pacific" },
  { id: "southeastasia", name: "Southeast Asia", geography: "Asia Pacific" },
  { id: "australiaeast", name: "Australia East", geography: "Asia Pacific" },
  { id: "australiasoutheast", name: "Australia Southeast", geography: "Asia Pacific" },
  { id: "australiacentral", name: "Australia Central", geography: "Asia Pacific" },
  { id: "japaneast", name: "Japan East", geography: "Asia Pacific" },
  { id: "japanwest", name: "Japan West", geography: "Asia Pacific" },
  { id: "koreacentral", name: "Korea Central", geography: "Asia Pacific" },
  { id: "koreasouth", name: "Korea South", geography: "Asia Pacific" },
  { id: "centralindia", name: "Central India", geography: "Asia Pacific" },
  { id: "southindia", name: "South India", geography: "Asia Pacific" },
  { id: "westindia", name: "West India", geography: "Asia Pacific" },
  { id: "indonesiacentral", name: "Indonesia Central", geography: "Asia Pacific" },
  { id: "malaysiawest", name: "Malaysia West", geography: "Asia Pacific" },
  { id: "newzealandnorth", name: "New Zealand North", geography: "Asia Pacific" },
  { id: "uaenorth", name: "UAE North", geography: "Middle East & Africa" },
  { id: "uaecentral", name: "UAE Central", geography: "Middle East & Africa" },
  { id: "qatarcentral", name: "Qatar Central", geography: "Middle East & Africa" },
  { id: "israelcentral", name: "Israel Central", geography: "Middle East & Africa" },
  { id: "southafricanorth", name: "South Africa North", geography: "Middle East & Africa" },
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
