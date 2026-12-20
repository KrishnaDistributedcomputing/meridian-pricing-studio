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
  const sites = [region, ...(secondaryRegion ? [secondaryRegion] : [])].map(regionById);
  function select(id:string, secondary:boolean) {
    const label = secondary ? secondLabel[model.id] ?? "Secondary region" : "Azure region";
    return <label>{label}
      <select aria-label={label} disabled={disabled} value={id} onChange={e=>{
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
    <small>Changing region checks local Azure rates. Global meters stay global. Verify SKU and zone availability{sites.some(r=>r.access) ? " and subscription access" : ""} before deployment.</small>
  </div>;
}
