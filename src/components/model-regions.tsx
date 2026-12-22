import { useEffect, useId, useState } from "react";
import { excludedServices, regionRequirements, type RegionalCoverage } from "@/lib/cost-models/region-guide";
import { regionById, regionsByGeography } from "@/lib/azure/regions";
import type { CostModel } from "@/lib/cost-models/types";
import type { Placement } from "@/lib/cost-models/regions";
import s from "./model-regions.module.css";

const groups = regionsByGeography().filter(g => g.geography !== "Global");
const secondLabel: Record<string,string> = {
  "enterprise-bom":"Transfer destination", "ai-rag":"GPU inference region", "data-platform":"Backup destination", "canada-dr":"Standby region",
};

const locations = groups.flatMap(g=>g.regions);

function useCoverage(id:string) {
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{id:string; attempt:number; data?:RegionalCoverage}>();
  useEffect(()=>{
    const controller = new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await fetch("/api/cost-models/regions?id="+encodeURIComponent(id),{signal:controller.signal});
        if (!response.ok) throw Error();
        const data:RegionalCoverage = await response.json();
        if (data.id !== id || !data.primary || !data.secondary || !Array.isArray(data.checks?.primary) ||
          !Array.isArray(data.checks.secondary)) throw Error();
        const ttl = Date.parse(data.fetchedAt) + 6*3600000 - Date.now();
        if (data.checks.primary.length + data.checks.secondary.length && !(ttl>0)) throw Error();
        if (controller.signal.aborted) return;
        setResult({id,attempt,data});
        if (ttl>0) timer=setTimeout(()=>retry(n=>n+1),ttl);
      } catch {
        if (!controller.signal.aborted) setResult({id,attempt});
      }
    }
    void load();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[id,attempt]);
  const current = result?.id===id && result.attempt===attempt ? result : undefined;
  return {data:current?.data, pending:!current, retry:()=>retry(n=>n+1)};
}

export function ModelRegions({model, reference, verified, disabled, change}: {
  model:CostModel; reference:Placement; verified:boolean; disabled?:boolean; change:(selection:Placement)=>void;
}) {
  const {id,region,secondaryRegion} = model;
  const hint = useId();
  const destination = secondLabel[id] ?? "Secondary region";
  const {data,pending,retry} = useCoverage(id);
  const requirements = regionRequirements(id);
  const checks = data ? [...data.checks.primary,...data.checks.secondary] : [];
  function reasons(site:string,secondary=false) {
    const unsupported = secondary ? [] : excludedServices(id,site);
    const missing = verified && site===(secondary ? secondaryRegion : region) ? [] :
      data?.[secondary ? "secondary" : "primary"][site] ?? [];
    return [
      ...(unsupported.length ? ["Outside published coverage for "+unsupported.join(", ")] : []),
      ...(missing.length ? ["No matching rate for "+missing.join(", ")] : []),
    ];
  }
  function select(selected:string,secondary=false) {
    const label = secondary ? destination : "Azure region";
    const blocked = new Map<string,string[]>();
    for (const location of locations) {
      const why = reasons(location.id,secondary);
      if (why.length) blocked.set(location.id,why);
    }
    const invalid = blocked.get(selected);
    const collision = (next:string) => secondary ? next===region :
      next===secondaryRegion && reasons(region,true).length>0;
    const eligible = (next:string)=>!blocked.has(next) && !collision(next);
    const alternative = [secondary ? reference.secondaryRegion : reference.region,"eastus","canadaeast","westeurope",...locations.map(r=>r.id)]
      .find(next=>next && next!==selected && eligible(next) && !regionById(next).access);
    const move = (next:string)=>change(secondary ? {region,secondaryRegion:next} :
      {region:next,secondaryRegion:next === secondaryRegion ? region : secondaryRegion});
    const note = hint+(secondary ? "-other" : "-main");
    return <div className={s.field}>
      <label>{label}
        <select aria-label={label} aria-describedby={note+" "+hint} disabled={disabled} value={selected}
          onChange={e=>move(e.target.value)}>
          {invalid && <option value={selected} disabled>{regionById(selected).name} · Check region</option>}
          {groups.map(group=>{
            const options = group.regions.filter(r=>!blocked.has(r.id));
            return options.length>0 && <optgroup key={group.geography} label={group.geography}>
              {options.map(r=><option key={r.id} value={r.id} disabled={collision(r.id)}>
                {r.name}{r.access ? " · "+r.access : ""}
              </option>)}
            </optgroup>;
          })}
        </select>
      </label>
      <div id={note} aria-live="polite">
        {invalid && <div className={s.warning}>{invalid.join(". ")}.
          {alternative && <button type="button" disabled={disabled} onClick={()=>move(alternative)}>Try {regionById(alternative).name}</button>}
        </div>}
        {regionById(selected).access && <div>{regionById(selected).access} · Confirm access with your subscription administrator.</div>}
      </div>
      {!!blocked.size && <details>
        <summary>Why are {blocked.size} regions filtered out?</summary>
        <ul>{Array.from(blocked,([key,why])=><li key={key}><b>{regionById(key).name}</b> · {why.join(". ")}</li>)}</ul>
      </details>}
    </div>;
  }
  const gateway = id==="tenant-gateway";
  const examples = [["northcentralus","US Midwest"],["eastus","US East Coast"],["canadaeast","Canadian resources"]]
    .filter(([key])=>!reasons(key).length);
  return <div className={s.locations}>
    {select(region)}
    {secondaryRegion && select(secondaryRegion,true)}
    <div className={s.guide} id={hint}>
      <b>Which region should I choose?</b>{" "}
      {gateway ? <>Place the gateway close to your tenants and backend.
        {examples.length>0 && <> Consider {examples.map(([key,area])=>regionById(key).name+" ("+area+")").join(", ")}.</>}
        {" "}This design needs API Management Standard v2 and GPT-5 mini in the same region.</> :
        id==="expressroute" ? "Choose the Azure region hosting your virtual network gateway. For a Canada Central gateway and Toronto handoff, select Canada Central here and Zone 1 for the handoff." :
        <>Choose a region near your users and data that meets your residency rules.
          {secondaryRegion && <> Use a distinct location for the {destination.toLowerCase()}. Check network latency and transfer fees between sites.
            {!reasons(region).length && !reasons(secondaryRegion,true).length &&
              <> You selected {regionById(region).name} for the main workload and {regionById(secondaryRegion).name} for “{destination}”.</>}</>}
          {!secondaryRegion && !reasons(reference.region).length && <> The example runs in {regionById(reference.region).name}.</>}</>}
      {requirements.some(item=>item.name.includes("Global Standard")) && <> Global Standard may process prompts outside the selected region. Check your data residency requirements.</>}
      <div role="status">{pending ? "Checking regional Azure prices…" :
        !data ? <>Regional price check unavailable. Select a region to check it directly. <button type="button" onClick={retry}>Retry region check</button></> :
        checks.length ? "Filtered using "+checks.length+" regional rate checks. The quote verifies all charges." :
        "Select a region to verify this workload’s rates."}</div>
      <details><summary>Region checks and limitations</summary>
        {checks.length>0 && <div>Rates checked for the base design · {checks.join(", ")}.</div>}
        Global rates stay global. Verify capacity, quota, availability zones and subscription access before deployment.
        {requirements.map(rule=><div key={rule.name}><a href={rule.source} target="_blank" rel="noopener noreferrer">{rule.name} regions on Microsoft Learn ↗</a></div>)}
      </details>
    </div>
  </div>;
}
