"use client";

import { useEffect, useRef, useState } from "react";
import { matchesQuote } from "@/lib/architecture/comparison";
import { regionLabel } from "@/lib/azure/regions";
import { modelReturnKey, validInputs } from "@/lib/cost-models/controls";
import { exampleCurrency, sampleModel, suggestion } from "@/lib/cost-models/walkthrough";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { asCurrency, withCurrency } from "@/lib/cost-models/currency";
import type { CurrencyCode } from "@/lib/pricing/types";
import { EstimateCurrency } from "./estimate-currency";
import { groupedArchitectures } from "@/lib/cost-models/families";
import { locate, locationQuery, placement } from "@/lib/cost-models/regions";
import type { CostModel, ModelQuote, ModelResult } from "@/lib/cost-models/types";
import { toCsv } from "@/lib/format";
import { GuidedQuantity } from "./guided-quantity";
import { ModelRegions } from "./model-regions";
import { QuoteFormula, QuoteTime } from "./quote-display";
import s from "./product-demo.module.css";
import c from "./costing-demo.module.css";

import type { Runbook } from "@/lib/architecture/runbooks/types";
export type GuidedModel = CostModel & {scenario:Runbook["scenario"]};

const stages = ["Architecture", "Region", "Usage", "Compare costs", "Use your quote"];
const titles = ["What are you building?", "Where will it run?", "How much will you use?", "What changed your bill?", "Take your estimate with you"];
const nextLabels = ["Choose region", "Set usage", "Calculate and compare", "Use your quote"];
function useMoney(currency:CurrencyCode) {
  const {money}=useDisplayFormat();
  return (value:number)=>chargeLabel(value,currency,money);
}
const defaults = (m:CostModel) => m.inputs.map(input=>String(input.initial));
function defaultModel(models:GuidedModel[]) {
  const params=new URLSearchParams(typeof window==="undefined" ? "" : window.location.search);
  const base=models.find(m=>m.id===params.get("model"));
  if(!base) return models.find(m=>m.id==="tenant-gateway") ?? models[0];
  return locate(base,params.get("region")??undefined,params.get("secondaryRegion")??undefined) ?? base;
}
const sixHours = 6 * 3600000;
type Pair = {base:ModelQuote; current:ModelQuote};

async function price(model:CostModel, values:number[], currency:CurrencyCode, signal:AbortSignal) {
  const response = await fetch("/api/cost-models", {
    method:"POST", headers:{"content-type":"application/json"}, signal,
    body:JSON.stringify({id:model.id, ...placement(model), currency, values}),
  });
  const data:ModelResult = await response.json();
  const quote = data.quote;
  if (!response.ok || !matchesQuote(quote,model,values,undefined,currency) || Date.now()-Date.parse(quote.pricedAt)>=sixHours)
    throw Error(data.error || "Azure could not verify each charge for this location. Retry or choose another region.");
  return quote;
}

function exportQuote(model:CostModel,{base,current}:Pair) {
  const currency = current.currency ?? "USD";
  const csv = toCsv([
    ["Architecture", model.title], ["Primary",model.region], ["Secondary",model.secondaryRegion ?? ""],
    ["Price source","Microsoft Azure retail rates in "+currency], ["Starting rates checked",base.pricedAt], ["Your rates checked",current.pricedAt],
    ["Usage", "Starting", "Your estimate"],
    ...model.inputs.map((i,k)=>[i.label,i.initial,current.values[k]]),
    ["Service","Charge","Meter location","Plan","Calculation","Starting "+currency+"/month","Your "+currency+"/month"],
    ...current.lines.map(line=>[line.service,line.role,line.region,line.commitment,line.usage,
      base.lines.find(item=>item.architectureRole===line.architectureRole)?.monthly ?? "",line.monthly]),
    ["Monthly",base.monthly,current.monthly],["Annual",base.annual,current.annual],["Upfront",base.upfront,current.upfront],
    ...model.assumptions.map(text=>["Starting assumption",text]),
  ]);
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}));
  link.href=url;
  link.download=model.id+"-"+currency+"-cost-comparison.csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

function Comparison({pair,model}:{pair:Pair;model:CostModel}) {
  const {base,current}=pair;
  const currency=current.currency ?? "USD";
  const money=useMoney(currency);
  const difference=current.monthly-base.monthly;
  const same=current.values.every((v,i)=>v===base.values[i]);
  return <>
    <p>Both estimates use {regionLabel(model.region)}{model.secondaryRegion && " and "+regionLabel(model.secondaryRegion)}. {same ?
      "You kept the starting quantities. Go back to try a different amount." :
      "The starting estimate uses the quantities shown in Usage."}</p>
    <section className={c.stats} aria-label="Monthly comparison" data-currency={currency}>
      <div>Starting monthly<strong>{money(base.monthly)}</strong></div>
      <div>Your monthly cost<strong>{money(current.monthly)}</strong></div>
      <div>Monthly change<strong>{Math.abs(difference)<.000001 ? "No change" : (difference>0 ? "+" : "−")+money(Math.abs(difference))}</strong></div>
    </section>
    <p><b>Annual</b> {money(current.annual)} · <b>Upfront</b> {current.upfront ? money(current.upfront) : "None"}</p>
    <p className={s.source}>Microsoft retail rates · Starting prices checked <QuoteTime value={base.pricedAt}/> · Your prices checked <QuoteTime value={current.pricedAt}/></p>
    <h3>Usage comparison</h3>
    {model.inputs.map((input,i)=><p key={input.label}>{input.label} · {base.values[i].toLocaleString("en-US")} → {current.values[i].toLocaleString("en-US")}</p>)}
    <h3>Monthly charges</h3>
    <p>Open a charge to see the meter, location and calculation.</p>
    {[...current.lines].sort((a,b)=>b.monthly-a.monthly).map(line=>{
      const initial=base.lines.find(b=>b.architectureRole===line.architectureRole);
      return <details key={line.architectureRole} className={c.charge}>
        <summary><span>{line.role}</span><b>{line.monthly ? money(line.monthly) : "Included"}</b></summary>
        <meter aria-label={line.role+" share of monthly total"} min={0} max={current.monthly || 1} value={line.monthly}/>
        <p>{line.service} · {line.region} · {line.commitment}</p>
        <p>{line.detail}</p>
        <div className={c.formula}><QuoteFormula parts={line.usageParts} currency={currency} fallback={line.usage}/></div>
        {initial && <p>Starting cost for this charge · {initial.monthly ? money(initial.monthly) : "Included"}</p>}
      </details>;
    })}
  </>;
}

export function CostingDemo({models}:{models:GuidedModel[]}) {
  const [step,setStep]=useState(0);
  const [params] = useState(()=>new URLSearchParams(typeof window==="undefined" ? "" : window.location.search));
  const [narrated,setNarrated]=useState(()=>params.get("sample")==="about");
  const [initialModel] = useState(()=>defaultModel(models));
  const [model,setModel]=useState(()=>sampleModel(initialModel,narrated));
  const {settings} = useDisplayFormat();
  const [choice,setChoice]=useState(()=>asCurrency(params.get("currency")) ?? (narrated ? exampleCurrency(model.id) : undefined));
  const currency = choice ?? settings.currency;
  const money=useMoney(currency);
  const reference=models.find(m=>m.id===model.id)!;
  const [initialFields]=useState(()=>{
    const change=suggestion(model.id,narrated,model.scenario);
    return model.inputs.map((input,i)=>String(narrated && i===change.index ? change.value : input.initial));
  });
  const [fields,setFields]=useState(initialFields);
  const changes = model.inputs.flatMap((input, i) => fields[i] === String(input.initial)
    ? [] : [input.label + " " + fields[i]]);
  const [priced,setPair]=useState<Pair>();
  const pair=(priced?.current.currency ?? "USD")===currency ? priced : undefined;
  const [error,setError]=useState("");
  const [storageError,setStorageError]=useState(false);
  const [attempt,retry]=useState(0);
  const heading=useRef<HTMLHeadingElement>(null);
  const valid=fields.every(v=>v.trim()) && validInputs(model,fields.map(Number));
  const ready=step>=3 && valid;
  const regionQuery=locationQuery(reference,model);
  const sampleQuery=narrated ? regionQuery+(regionQuery?"&":"?")+"sample=about" : regionQuery;
  const query=choice ? withCurrency(sampleQuery,currency) : sampleQuery;
  const design="/architectures/"+model.id+query;
  const groups=groupedArchitectures(models);
  // Store only the public configuration. Private quantities remain in this tab.
  useEffect(()=>{
    if (!params.has("model") && model===initialModel && !query) {
      if (window.location.hash==="#costing" && window.location.search) history.replaceState(history.state,"","/demo#costing");
      return;
    }
    const url="/demo?model="+encodeURIComponent(model.id)+query.replace("?","&")+"#costing";
    if (window.location.hash==="#costing") history.replaceState(history.state,"",url);
  },[model,initialModel,params,query]);
  function restart() {
    const original=params.get("sample")==="about";
    setNarrated(original);
    setModel(sampleModel(initialModel,original));
    setFields(initialFields);
    setChoice(asCurrency(params.get("currency")) ?? (original ? exampleCurrency(initialModel.id) : undefined));
    setStorageError(false);
    go(0);
  }
  const {index:sample,value:target,name,rationale}=suggestion(model.id,narrated,model.scenario);
  const example=model.inputs[sample];

  function select(next:GuidedModel) {
    setNarrated(false);
    setModel(next);
    setFields(defaults(next));
    setPair(undefined);
    setError("");
    setStorageError(false);
  }
  function chooseCurrency(next:CurrencyCode) {
    setChoice(next);
    setPair(undefined);
    setError("");
  }

  function go(next:number) {
    if(next<3) {setPair(undefined);setError("");}
    setStep(next);
    requestAnimationFrame(()=>{
      heading.current?.focus({preventScroll:true});
      heading.current?.scrollIntoView({block:"start"});
    });
  }
  useEffect(()=>{
    if(!ready) return;
    const controller=new AbortController();
    const {signal}=controller;
    let expiry:ReturnType<typeof setTimeout>;
    const timeout=setTimeout(()=>controller.abort(),90000);
    let disposed=false;
    async function calculate(){
      try {
        const values=fields.map(Number);
        const base=await price(model,model.inputs.map(i=>i.initial),currency,signal);
        const current=values.every((v,i)=>v===base.values[i]) ? base : await price(model,values,currency,signal);
        if(disposed) return;
        const remaining=sixHours+Math.min(Date.parse(base.pricedAt),Date.parse(current.pricedAt))-Date.now();
        if(remaining<=0) throw Error("Prices have expired. Check the rates again.");
        setPair({base,current});
        expiry=setTimeout(()=>{
          setPair(undefined);
          setError("Prices have expired. Check the rates again.");
        },remaining);
      } catch(e) {
        if(!disposed) setError(signal.aborted ? "Azure took too long to respond. Please retry." :
          e instanceof Error ? e.message : "Unable to verify the current Azure rates.");
      } finally { clearTimeout(timeout); }
    }
    void calculate();
    return ()=>{disposed=true;controller.abort();clearTimeout(timeout);clearTimeout(expiry);};
  },[ready,model,fields,attempt,currency]);

  function openEditor() {
    if(!pair) return;
    try {
      sessionStorage.setItem(modelReturnKey,JSON.stringify({
        id:model.id,...placement(model),currency,values:pair.current.values,name:model.title,controls:false,share:false,at:Date.now(),
      }));
    } catch {
      setStorageError(true);
      return;
    }
    window.location.assign("/?model="+encodeURIComponent(model.id)+withCurrency(regionQuery,currency).replace("?","&")+"#cost-models");
  }
  const locked=(index:number)=>index>step && (index>step+1 || (step===2 && !valid) || (step===3 && !pair));

  return <main className={s.tour} id="costing">
    <header className={s.head}>
      <div><div className={s.tag}>Guided demo · Azure retail prices</div>
        <h1>Build an Azure cost estimate</h1>
        <p>Choose a design, try a change and see which services drive your bill.</p>
      </div>
      <a href="/estimates" className="btn">Import a Calculator estimate</a>
    </header>
    <div className={s.layout}>
      <nav aria-label="Costing steps" className={s.rail}>
        {stages.map((title,i)=><button key={title} disabled={locked(i)}
          aria-current={i===step ? "step" : undefined} onClick={()=>go(i)}><span>{i+1}</span>{title}</button>)}
      </nav>
      <select className={s.mobile+" text-input"} value={step} aria-label="Costing step" onChange={e=>go(Number(e.target.value))}>
        {stages.map((title,i)=><option key={title} value={i} disabled={locked(i)}>{i+1}. {title}</option>)}
      </select>
      <section className={s.panel+" "+c.panel}>
        <div className={s.row}><strong>Step {step+1} of {stages.length}</strong>
          <button className={s.restart} onClick={restart}>Start over</button>
        </div>
        <progress aria-label="Costing progress" max={stages.length} value={step+1}/>
        <h2 tabIndex={-1} ref={heading}>{titles[step]}</h2>
        {step>0 && <div className={c.context}>{model.title} · {regionLabel(model.region)}
          {model.secondaryRegion && " / "+regionLabel(model.secondaryRegion)}</div>}
        {step===0 && <>
          <p>Choose from {models.length} portal designs. Each one includes a suggested change you can price.</p>
          <div className={c.picks}>
            {["tenant-gateway","avd","expressroute"].map((id,i)=>
              <button key={id} aria-pressed={model.id===id} onClick={()=>select(models.find(m=>m.id===id)!)}>
                {["Shared AI gateway","Virtual desktops","ExpressRoute"][i]}
              </button>)}
          </div>
          <label className={c.select}>Architecture
            <select className="text-input" value={model.id} onChange={e=>select(models.find(m=>m.id===e.target.value)!)}>
              {groups.map(group=><optgroup key={group.id} label={group.label}>
                {group.items.map(m=><option key={m.id} value={m.id}>{m.title}</option>)}
              </optgroup>)}
            </select>
          </label>
          <div className={c.overview}>
            <span>{Object.keys(model.meterSites).length} charges · {model.inputs.length} adjustable inputs</span>
            <h3>{model.title}</h3>
            <p>{model.purpose}</p>
            {changes.length > 0 && <p>Compare the starting quantities with your selection in {currency}. Adjust these values in Usage.</p>}
            {changes.length > 0 && <strong>{changes.join(" · ")}</strong>}
            <div className={c.tags}>{Object.keys(model.meterSites).map(role=><span key={role}>{role}</span>)}</div>
          </div>
          <details className={c.scope}><summary>Starting assumptions and exclusions</summary>
            {model.assumptions.map(a=><p key={a}>{a}</p>)}</details>
        </>}
        {step===1 && <>
          <p>Keep the starting location or try a region close to your users. The same locations apply to both estimates.</p>
          <EstimateCurrency value={currency} onChange={chooseCurrency}/>
          <ModelRegions model={model} reference={reference} verified={false} change={site=>{
            const next=locate(reference,site.region,site.secondaryRegion);
            if(next) setModel(sampleModel(next,narrated));
          }}/>
        </>}
        {step===2 && <>
          <p>Change a quantity to test its impact. Keep the other fields at their starting values for a direct comparison.</p>
          {example && target!=null && <div className={c.example}>
            <div><b>{name}</b><p>{rationale}</p></div>
            <p><b>{example.label}</b> · {example.initial.toLocaleString("en-US")} → {target.toLocaleString("en-US")}</p>
            <button className="btn" onClick={()=>setFields(fields.map((v,i)=>i===sample ? String(target) : v))}>Try this change</button>
          </div>}
          <div className={c.grid}>{model.inputs.map((input,i)=>
            <GuidedQuantity key={input.label} input={input} value={fields[i]}
              change={next=>setFields(fields.map((v,j)=>i===j ? next : v))}/>
          )}</div>
          <button className={s.restart} onClick={()=>setFields(defaults(model))}>Restore starting quantities</button>
          <details className={c.scope}><summary>How the starting design is sized</summary>
            {model.assumptions.map(a=><p key={a}>{a}</p>)}</details>
        </>}
        {step>=3 && !pair && (error ? <div className={s.sourceBox}>
          <p role="alert">{error}</p>
          <div className={c.picks}><button onClick={()=>{setError("");retry(n=>n+1);}}>Retry pricing</button>
            <button onClick={()=>go(1)}>Change region</button></div>
        </div> : <p role="status">Checking Microsoft prices and calculating your estimate…</p>)}
        {step===3 && pair && <Comparison pair={pair} model={model}/>}
        {step===4 && pair && <>
          <div className={c.overview}>
            <span>Estimated monthly cost</span><h3>{money(pair.current.monthly)}</h3>
            <p>{pair.current.lines.length} charges · {money(pair.current.annual)} per year</p>
          </div>
          <h3>Save or share</h3>
          <p>Continue with these quantities in the quote editor. It rechecks the prices before you sign in to save or create a read-only link. Nothing has been saved yet.</p>
          <div className={c.picks}><button onClick={()=>exportQuote(model,pair)}>Download comparison CSV</button></div>
          {storageError && <p role="alert">Allow session storage to carry your choices into the quote editor, or download the CSV.</p>}
          <h3>Check the billing estimate</h3>
          <p>Use the same services, regions, usage and commitment terms in Microsoft’s Azure Pricing Calculator. Export its Excel estimate and import it here as your primary billing estimate. Your retail comparison stays separate.</p>
          <div className={s.caption}><a href="https://azure.microsoft.com/en-us/pricing/calculator/" target="_blank" rel="noopener noreferrer">Open Azure Pricing Calculator ↗</a>
            <a href="/estimates">Import Calculator workbook</a>
            <a href="/demo#calculator">Preview Excel in this tab</a></div>
        </>}
        <footer className={s.controls}>
          <button className="btn" disabled={!step} onClick={()=>go(step-1)}>Back</button>
          {step===4 ? <button className="btn primary" disabled={!pair} onClick={openEditor}>Open quote editor →</button> :
            <button className="btn primary" disabled={locked(step+1)} onClick={()=>go(step+1)}>{nextLabels[step]} →</button>}
        </footer>
        <div className={s.caption}><span>{currency} list prices · Agreement discounts and taxes excluded</span>
          <a href={"/about?model="+encodeURIComponent(model.id)+(choice?"&currency="+currency:"")+"#how-it-works"} target="_blank" rel="noopener noreferrer">Explore the interactive diagram ↗</a>
          <a href={design} target="_blank" rel="noopener noreferrer">View architecture ↗</a>
        </div>
      </section>
    </div>
  </main>;
}
