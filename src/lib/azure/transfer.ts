import { REGIONS, regionById, type AzureRegion } from "./regions";

function continent(region: AzureRegion) {
  if (region.geography === "Asia Pacific") return /^(australia|newzealand)/.test(region.id) ? "OCEANIA" : "ASIA";
  if (region.geography === "Middle East & Africa") return "MEA";
  if (region.geography === "South America") return "LATAM";
  return region.geography;
}

/** Use the Microsoft network unless a different routing product is explicitly selected. */
export function transferMeter(region: string, destination?: string) {
  const productName = "Rtn Preference: MGN";
  if (destination === undefined) return { productName, meterName: "Standard Data Transfer Out" };
  const target = REGIONS.find(r => r.id !== "global" && (r.name === destination || r.id === destination));
  if (!target || target.id === region) return null;
  const source = continent(regionById(region));
  if (source === continent(target)) return { productName, meterName: "Standard Inter-Region Data Transfer" };
  const zone = source === "North America" || source === "Europe" ? "NAM or EU" : source;
  return {
    productName: "Bandwidth Inter-Region",
    meterName: `Inter Continent Data Transfer Out - ${zone} To Any`,
    scope: "Intercontinental" as const,
  };
}
