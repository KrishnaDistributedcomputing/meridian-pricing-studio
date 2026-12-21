import { useId } from "react";
import { regionById, regionsByGeography } from "@/lib/azure/regions";
import type { CostModel } from "@/lib/cost-models/types";
import type { Placement } from "@/lib/cost-models/regions";
import s from "./model-regions.module.css";

const groups = regionsByGeography().filter(g => g.geography !== "Global");
const secondLabel: Record<string,string> = {
  "enterprise-bom":"Transfer destination", "ai-rag":"GPU inference region", "data-platform":"Backup destination", "canada-dr":"Standby region",
};

export function ModelRegions({model, disabled, change}: {
  model: CostModel; disabled?: boolean; change: (selection:Placement)=>void;
}) {
  const {region, secondaryRegion} = model;
  const hint = useId();
  const sites = [region, ...(secondaryRegion ? [secondaryRegion] : [])].map(regionById);
  const destination = secondLabel[model.id] ?? "Secondary region";
  const example = secondaryRegion
    ? `Choose ${sites[0].name} for the main workload and ${sites[1].name} for “${destination}”.`
    : model.id === "expressroute"
      ? "A gateway in Canada Central with a Toronto handoff uses Canada Central here and Zone 1 below."
      : `If your team works remotely but the app runs in ${sites[0].name}, choose ${sites[0].name}.`;
  function select(id:string, secondary:boolean) {
    const label = secondary ? destination : "Azure region";
    return <label>{label}
      <select aria-label={label} aria-describedby={hint} disabled={disabled} value={id} onChange={e=>{
        const next = e.target.value;
        change(secondary ? {region, secondaryRegion:next} : {region:next, secondaryRegion:next === secondaryRegion ? region : secondaryRegion});
      }}>
        {groups.map(group => <optgroup key={group.geography} label={group.geography}>
          {group.regions.map(r=><option key={r.id} value={r.id} disabled={secondary && r.id===region}>
            {r.name}{r.access ? " · "+r.access : ""}
          </option>)}
        </optgroup>)}
      </select>
    </label>;
  }
  return <div className={s.locations}>
    {select(region,false)}
    {secondaryRegion && select(secondaryRegion,true)}
    <small id={hint}>Changing region checks local Azure rates. Global meters stay global. Verify SKU and zone availability{sites.some(r=>r.access) ? " and subscription access" : ""} before deployment.
      <br/><b>Example</b> {example}</small>
  </div>;
}
