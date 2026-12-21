"use client";

import { useEffect, useRef, useState } from "react";
import { changedCharges, matchesQuote, quoteCsv } from "@/lib/architecture/comparison";
import { chargeLabel } from "@/lib/architecture/charge-label";
import type { ReferenceUpdate } from "@/lib/architecture/reference/types";
import type { Runbook } from "@/lib/architecture/runbooks/types";
import { controlInputs, validInputs, withControls } from "@/lib/cost-models/controls";
import type { CostModel, ModelQuote, ModelResult } from "@/lib/cost-models/types";
import { useDisplayFormat } from "@/lib/display-client";
import { placement } from "@/lib/cost-models/regions";
import { regionLabel } from "@/lib/azure/regions";
import s from "./operating-guide.module.css";

function download(model:CostModel, quote:ModelQuote) {
  const url=URL.createObjectURL(new Blob(["\ufeff"+quoteCsv(model,quote)],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url;
  a.download="Meridian-"+model.id+"-USD.csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

type Props = {
  model: CostModel; update?: ReferenceUpdate; current?: ModelQuote; roles:string[]; scenario:Runbook["scenario"];
  apply:(quote:ModelQuote)=>void; save: (quote:ModelQuote)=>void;
};
export function ArchitectureScenario({ model, current, roles, scenario, apply, save, update }: Props) {
  const full=withControls(model);
  const start=model.inputs.length;
  const [fields,setFields]=useState(()=>full.inputs.map((input,i)=>String(current?.values[i] ?? input.initial)));
  const [preview,setPreview]=useState<ModelQuote>();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const { money,dateTime,settings }=useDisplayFormat();
  const usd=(n:number)=>chargeLabel(n,"USD",money);
  const comparison=useRef<HTMLDivElement>(null);
  const jumpToComparison=useRef(false);
  useEffect(()=>{
    if (jumpToComparison.current && (preview || error)) {
      jumpToComparison.current=false;
      comparison.current?.focus({preventScroll:true});
      comparison.current?.scrollIntoView({block:"start"});
    }
  },[preview,error]);
  const controller=useRef<AbortController | null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const numbers=fields.map(Number);
  const valid=fields.every(raw=>raw.trim()!=="") && validInputs(full,numbers);
  const normal=(list:number[])=>list.slice(start).some(Boolean) ? list : list.slice(0,start);
  const inputs=normal(numbers);
  const dirty=!!current && (inputs.length!==current.values.length || inputs.some((v,i)=>current.values[i]!==v));
  function edit(values:string[]) {
    jumpToComparison.current=false;
    controller.current?.abort();
    setPending(false);
    setError("");
    setPreview(undefined);
    setFields(values);
  }
  async function compare(next:string[], jump=false) {
    if (!current || !next.every(Boolean) || !validInputs(full,next.map(Number))) return;
    edit(next);
    jumpToComparison.current=jump;
    const values=normal(next.map(Number));
    const ctrl = new AbortController();
    controller.current=ctrl;
    setPending(true);
    try {
      const res=await fetch("/api/cost-models",{
        method:"POST",signal:ctrl.signal,headers:{"content-type":"application/json"},
        body:JSON.stringify({id:model.id,...placement(model),values,...(values.length>start ? {controls:true} : {})}),
      });
      const result:ModelResult=await res.json();
      if(ctrl.signal.aborted) return;
      if(!res.ok || !matchesQuote(result.quote,model,values,roles)) {
        setError(res.status===429 ? "Too many requests. Wait a minute before trying again." : (result.error ?? "A complete Azure quote is unavailable.") + " The current estimate is unchanged.");
        return;
      }
      setPreview(result.quote);
    } catch {
      if(!ctrl.signal.aborted) setError("Could not reach Azure pricing. Retry to compare these quantities.");
    } finally {
      if(!ctrl.signal.aborted) setPending(false);
    }
  }
  function field(i:number) {
    const {label,min,max,step}=full.inputs[i];
    const n=numbers[i];
    const invalid=!fields[i]||!Number.isSafeInteger(n)||n<min||n>max||(n-min)%step!==0;
    if (model.id === "expressroute" && i === 5) return <label key={label}>{label}
      <select className="text-input" value={fields[i]} onChange={e=>edit(fields.map((raw,j)=>j===i ? e.target.value : raw))}>
        {[1,2,3,4].map(zone=><option key={zone} value={zone}>Zone {zone}</option>)}
      </select>
      <small>Use the billing zone of the provider’s peering location. This is separate from the gateway region and its availability zones.</small>
    </label>;
    return <label key={label}>{label}
      <input type="number" className="text-input" inputMode="numeric" value={fields[i]} min={min} max={max} step={step}
        aria-invalid={invalid} aria-label={label} onChange={e=>edit(fields.map((raw,j)=>j===i ? e.target.value : raw))} />
      {invalid && <small role="alert">Enter {min} to {max} in steps of {step}.</small>}
      {i>=start && <small>{controlInputs[i-start].detail}</small>}
    </label>;
  }
  // Absolute targets for the optional rows. Retain custom usage and any
  // larger allowance already in the applied design on every comparison.
  const proposed = update && current ? [
    ...current.values.slice(0,start),
    ...update.controls.map((target, i) => Math.max(target, current.values[start + i] ?? 0)),
  ] : [];
  const covered = !!current && proposed.length > 0 && proposed.every((v, i) => v === (current.values[i] ?? 0));
  const delta=preview && current ? preview.monthly-current.monthly : 0;
  return <section className={s.panel} id="scenario">
    <h2>Compare a change</h2>
    <p>Try the suggested exercise or enter your own quantities. Review the new monthly charges before changing the diagram. No Azure resources are deployed.</p>
    {update && <section className={s.plan} id="control-plan" aria-label="Reference design costs">
      <h3>{update.title}</h3>
      <p>{update.basis}</p>
      <ul>{update.controls.map((quantity,i) => quantity > 0 && <li key={i}>
        {controlInputs[i].label} <b>{quantity.toLocaleString(settings.locale)}</b>
      </li>)}</ul>
      <p>The comparison keeps your applied workload quantities and any higher control quantities. Review the difference before applying changes.</p>
      <button type="button" className="btn primary" disabled={!current || pending || covered}
        onClick={() => void compare(proposed.map(String),true)}>{covered ? "Controls already covered" : "Compare control costs"}</button>
      {!current && <p role="status">Waiting for current prices. <a href="#assumptions">Check pricing status</a></p>}
      {pending && <p role="status">Checking Azure prices…</p>}
    </section>}
    <div className={s.scenario}>
      <h3>{scenario.name}</h3>
      <p>{scenario.rationale}</p>
      <p><strong>{model.inputs[scenario.index].label}</strong> · Starting design {model.inputs[scenario.index].initial.toLocaleString(settings.locale)} → {scenario.value.toLocaleString(settings.locale)}</p>
      <button type="button" className="btn" disabled={!current || pending}
        onClick={()=>void compare(full.inputs.map((input,i)=>String(i===scenario.index?scenario.value:input.initial)))}>Price suggested scenario</button>
      <p>This example starts from the default design. Existing optional charges are excluded from the suggestion.</p>
    </div>
    <div className={s.grid}>{model.inputs.map((_,i)=>field(i))}</div>
    <section className={s.extras} id="control-costs">
      <h3>Optional controls and recovery costs</h3>
      <p>Enter additional monthly quantities for {regionLabel(model.region)}. Zero leaves the service out. Check regional support, data residency and costs already covered by your platform team.</p>
      <div className={s.grid}>{controlInputs.map((_,i)=>field(start+i))}</div>
      <p>One estimate uses the meter’s published ingestion allowance once. Shared subscription usage can reduce the allowance available to you. A recovery copy alone cannot restore a running service.</p>
    </section>
    <div className={s.buttons}>
      <button className="btn primary" type="button" disabled={!current || !valid || pending || !dirty} onClick={()=>void compare(fields)}>{pending ? "Checking Azure prices…" : "Compare prices"}</button>
      <button className="btn" type="button" onClick={()=>edit(full.inputs.map((_,i)=>String(current?.values[i] ?? full.inputs[i].initial)))}>Discard changes</button>
      {current && <button type="button" className="btn" onClick={()=>download(model,current)}>Download current CSV</button>}
    </div>
    <div ref={comparison} className={s.comparison} tabIndex={-1}>
    {error && <p role="alert">{error}</p>}
    {!current && <p role="status">Comparison requires a complete Azure quote. <a href="#assumptions">Check pricing status ↑</a></p>}
    {current && !preview && dirty && !pending && !error && <p role="status">The current estimate still uses the applied quantities above.</p>}
    {current && preview && <div aria-live="polite" data-comparison={preview.monthly}>
      <div className={s.numbers}>
        <div><span>Current / month</span><b>{usd(current.monthly)}</b></div>
        <div><span>Proposed / month</span><b>{usd(preview.monthly)}</b></div>
        <div><span>Monthly change</span><b>{delta === 0 ? "No change" : Math.abs(delta) < .01
          ? (delta > 0 ? "Increase " : "Decrease ") + usd(Math.abs(delta)) : (delta > 0 ? "+" : "") + usd(delta)}</b></div>
      </div>
      <p>Proposed annual total {usd(preview.annual)} · Oldest Azure rate {dateTime(preview.pricedAt)}. The comparison includes any rate changes.</p>
      <ul className={s.changes}>{changedCharges(current,preview).map((line,i)=><li key={i}>{line.name} · {line.before === line.after
          ? <strong>{line.after === 0 ? "No additional charge at this usage" : "Unchanged at " + usd(line.after)}</strong>
          : <>{usd(line.before)} → <strong>{usd(line.after)}</strong></>}</li>)}</ul>
      <div className={s.buttons}>
        <button type="button" className="btn primary" onClick={()=>apply(preview)}>Apply to architecture</button>
        <button type="button" className="btn" onClick={()=>download(model,preview)}>Download proposed CSV</button>
        <button type="button" className="btn" onClick={()=>save(preview)}>Review to save or share</button>
      </div>
    </div>}
    </div>
  </section>;
}
