import { REGIONS, regionLabel } from "@/lib/azure/regions";
import type { WorkDraft } from "@/lib/azure/resolve";
import type { CostModel } from "./types";

export type Placement = { region: string; secondaryRegion?: string };
export const secondSites: Partial<Record<string, string>> = {
  "canada-dr": "canadaeast", "ai-rag": "eastus", "web-active-active": "westus3", "data-platform": "canadaeast",
  "enterprise-bom": "eastasia",
};
const allowed = new Set(REGIONS.filter(r => r.id !== "global").map(r => r.id));
export function placement({region, secondaryRegion}: Placement): Placement {
  return {region, secondaryRegion};
}
export function moved(a: Placement, b: Placement) {
  return a.region !== b.region || a.secondaryRegion !== b.secondaryRegion;
}

/** A price request may select a deployment region, never arbitrary meter filters.
 * Swapping sites keeps two distinct locations when picking the other site's region. */
export function locate<T extends CostModel>(base: T, region: unknown = base.region, secondary: unknown = undefined): T | undefined {
  if (typeof region !== "string" || !allowed.has(region)) return;
  if (base.secondaryRegion) {
    if (secondary === undefined) secondary = region === base.secondaryRegion ? base.region : base.secondaryRegion;
    if (typeof secondary !== "string" || !allowed.has(secondary) || secondary === region) return;
  } else if (secondary !== undefined) return;
  if (base.region === region && secondary === base.secondaryRegion) return base;
  const secondaryRegion = secondary as string | undefined;
  const names = new Map([[regionLabel(base.region),regionLabel(region)]]);
  if (base.secondaryRegion && secondaryRegion) names.set(regionLabel(base.secondaryRegion),regionLabel(secondaryRegion));
  // One pass is important when the primary and secondary are swapped.
  const rename = (s:string) => s.replace(/Canada Central|Canada East|East US|West US 3|East Asia/g, match => names.get(match) ?? match);
  return { ...base, region, secondaryRegion, title: base.id === "canada-dr" ? "Regional warm standby" : base.title,
    purpose:rename(base.purpose), assumptions:base.assumptions.map(rename) };
}

export function locationQuery(base: Placement, next: Placement) {
  if (!moved(base, next)) return "";
  return "?region=" + next.region + (next.secondaryRegion ? "&secondaryRegion=" + next.secondaryRegion : "");
}

export function placeDrafts(base: CostModel, selected: CostModel, drafts: WorkDraft[]) {
  if (!moved(base, selected)) return;
  for (const draft of drafts) {
    // Provider charges follow the contracted peering location, not the VNet.
    if (base.meterSites[String(draft.role)] === "zone" && draft.lockRegion === true &&
        /^zone[1-4]$/.test(String(draft.region))) continue;
    if (draft.region === base.region) draft.region = selected.region;
    else if (base.secondaryRegion && draft.region === base.secondaryRegion) draft.region = selected.secondaryRegion;
    else if (String(draft.region).toLowerCase() !== "global") throw new Error("Unexpected architecture location.");
    if (draft.kind === "vm" && draft.egress && typeof draft.egress === "object" &&
        (draft.egress as WorkDraft).mode === "inter-region") {
      if (!selected.secondaryRegion) throw new Error("Choose a VM transfer destination.");
      draft.egress = {...draft.egress, destination:regionLabel(selected.secondaryRegion)};
    }
    if (draft.kind === "bandwidth" && draft.mode === "inter-region") {
      if (!selected.secondaryRegion) throw new Error("Choose a transfer destination.");
      draft.destination = regionLabel(selected.secondaryRegion);
    }
  }
}
