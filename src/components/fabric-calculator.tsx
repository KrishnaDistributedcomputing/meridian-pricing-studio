"use client";

import { useEffect, useRef, useState } from "react";
import { regionLabel } from "@/lib/azure/regions";
import { calculateFabric, FABRIC_REGIONS, limits, pilot, PLANS, scenarios, SKUS, validFabricInput, type FabricInput, type FabricLine, type FabricRates } from "@/lib/fabric/engine";
import { useDisplayFormat } from "@/lib/display-client";
import { toCsv } from "@/lib/format";
import type { BillingPart } from "@/lib/pricing/basis";
import { QuoteFormula } from "./quote-display";
import { api } from "./api";
import { FabricDiagram } from "./fabric-diagram";
import s from "./fabric.module.css";

type Budget = ReturnType<typeof calculateFabric>;
type Numeric = keyof typeof limits;
const returnKey = "meridian.fabric.quote";
const hoursLabel = (hours: number) => hours === 730 ? "Always on · 730 h average" : hours === 176 ? "22 days × 8 hours" : hours === 0 ? "Paused all month" : hours + " active hours";
const source = "https://azure.microsoft.com/en-us/pricing/details/microsoft-fabric/";
const proSource = "https://www.microsoft.com/en-us/microsoft-fabric/features/power-bi/pricing";
const exportTime = (stamp: string) => new Date(stamp).toISOString().slice(0, 16).replace("T", " ") + " UTC";

function exportBudget(input: FabricInput, rates: FabricRates, q: Budget) {
  const data = toCsv([
    ["Microsoft Fabric",regionLabel(input.region),"F" + input.cu,PLANS[input.plan],"USD",exportTime(rates.pricedAt)],
    ["Component","Calculation","Quantity","Rate (USD)","Monthly (USD)","Annual run rate (USD)","Source"],
    ...q.lines.map(l => [l.label,l.formula,l.quantity,l.rate,l.monthly.toFixed(6),(l.monthly*12).toFixed(6),
      l.key === "extra" ? "Budget assumption" : l.key === "pro" ? "Seat assumption · " + proSource : "Azure retail · " + source]),
    ["Total","","","",q.monthly.toFixed(2),q.annual.toFixed(2)],
    ["Reservation term commitment (already amortized)",q.commitment.toFixed(2)],
    [],["Inputs","Value"],...Object.entries(input).map(([k,v])=>[k,String(v)]),
    ["Exclusions","Overage, pause settlement and services beyond the external budget. Validate licensing and recovery with your tenant."],
  ]);
  const href = URL.createObjectURL(new Blob(["\ufeff",data], {type:"text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = href;
  link.download = "Meridian-Fabric-F" + input.cu + "-" + input.region + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(href),1000);
}

// Keep the CSV formula unchanged. Render the same quantities and rates using profile formats.
function formulaParts({ key, quantity, rate }: FabricLine, hours: number, term: number): BillingPart[] {
  switch (key) {
    case "payg": return [quantity, " CU × ", hours, " h × ", { rate }, "/CU-h"];
    case "ri1":
    case "ri3": return [quantity, " CU × ", { rate }, " ÷ ", term, " months"];
    case "spark": return [quantity, " CU-h × ", { rate }];
    case "pro": return [quantity, " new seats × ", { rate }, "/month"];
    case "extra": return ["Monthly budget · ", { rate }];
    default: return [quantity, " GB × ", { rate }, "/GB-month"];
  }
}

type Reply = {rates?:FabricRates; error?:string; sheetId?:string};
export function FabricCalculator() {
  const { money: formatMoney, dateTime, settings } = useDisplayFormat();
  const money = (value: number) => formatMoney(value, "USD");
  const [input, setInput] = useState<FabricInput>(pilot);
  const [name,setName] = useState("Microsoft Fabric analytics");
  const [rates,setRates] = useState<FabricRates>();
  const [previous,setPrevious] = useState<FabricRates>();
  const [request,setRequest] = useState(0);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [saved,setSaved] = useState("");
  const [link,setLink] = useState("");
  const region = input.region;
  const currentRequest = useRef(0);
  const licenseDetails = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (licenseDetails.current && (input.coveredAuthors > input.authors || input.coveredViewers > input.viewers)) {
      licenseDetails.current.open = true;
    }
  }, [input.authors, input.viewers, input.coveredAuthors, input.coveredViewers]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(returnKey);
      if (!raw) return;
      sessionStorage.removeItem(returnKey);
      const draft = JSON.parse(raw);
      if (validFabricInput(draft.input) && typeof draft.name === "string" && Date.now() - draft.at < 1800000) {
        setInput(draft.input); setName(draft.name);
        setNotice("Your draft is back. Review the latest rates and choose Save quote when ready.");
      }
    } catch { /* A visitor can use the calculator with browser storage blocked. */ }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = currentRequest.current !== request;
    currentRequest.current = request;
    setLoading(true);
    setError("");
    const task = refresh
      ? api<Reply>("/api/fabric", {method:"POST", body:JSON.stringify({region, refresh:true}), signal:controller.signal})
      : api<Reply>("/api/fabric?region="+encodeURIComponent(region), {signal:controller.signal});
    void task.then(data => {
      if (!data.rates || data.rates.region !== region) throw new Error();
      if (!controller.signal.aborted) setRates(data.rates);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setRates(undefined);
        setError("Azure rates are unavailable for this region. Refresh prices to try again.");
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  },[region,request]);

  const valid = validFabricInput(input);
  const active = rates && rates.region === region && !loading && valid ? rates : undefined;
  const q = active ? calculateFabric(input,active) : undefined;
  const prior = previous?.region === region && valid ? calculateFabric(input,previous) : undefined;
  function clear() { setNotice(""); setPrevious(undefined); setSaved(""); setLink(""); }
  function patch(values: Partial<FabricInput>) {
    clear();
    if (rates) setError("");
    setInput(prev=>({...prev,...values}));
  }
  function number(key: Numeric, label: string) {
    const v = input[key];
    const max = key === "coveredAuthors" ? input.authors : key === "coveredViewers" ? input.viewers : limits[key];
    return <label>{label}<input type="number" min="0" max={Number.isFinite(max) ? max : limits[key]} required
      step={key === "pro" || key === "extra" ? "0.01" : "1"} value={Number.isFinite(v) ? v : ""}
      onChange={e=>patch({[key]:e.target.valueAsNumber})} /></label>;
  }

  async function save() {
    if (!q || !active || !name.trim() || busy) return;
    setBusy(true);setError("");setNotice("");
    try {
      const res = await fetch("/api/fabric", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({input,expected:active,name:name.trim()})});
      if (res.status === 401) {
        try {
          sessionStorage.setItem(returnKey,JSON.stringify({input,name,at:Date.now()}));
          window.location.assign("/login?next=%2Ffabric%23budget");
        } catch { setError("Enable session storage to keep this draft through sign-in, or sign in in a new tab."); }
        return;
      }
      const data = await res.json() as Reply;
      if (res.status===409 && data.rates?.region === region) {
        setPrevious(active);setRates(data.rates);
        setNotice("Azure rates changed. Review the updated charges before saving again.");
        return;
      }
      if (!res.ok || !data.sheetId) throw new Error(data.error || "Check your what-if sheets before trying again.");
      setSaved(data.sheetId);setNotice("Quote saved to your private what-if sheets.");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to confirm the save."); }
    finally { setBusy(false); }
  }
  async function share() {
    if (!saved || busy) return;
    setBusy(true);setError("");
    try {
      if (link) {
        await api("/api/sheets/"+encodeURIComponent(saved)+"/links/"+encodeURIComponent(link), {method:"DELETE"});
        setLink("");setNotice("Read-only link revoked.");
      } else {
        const record = await api<{token:string}>("/api/sheets/"+encodeURIComponent(saved)+"/links",{method:"POST",body:"{}"});
        setLink(record.token);setNotice("Link created. Anyone with the link can view this quote and future edits for 90 days.");
      }
    } catch { setError("Check the sharing settings on your saved sheet before trying again."); }
    finally {setBusy(false);}
  }

  return <>
    <div className={s.scenarios}>
      <div role="group" aria-label="Example workloads">
        {scenarios.map(item => <button type="button" key={item.label} disabled={busy}
          aria-pressed={Object.entries(item.input).every(([k,v])=>k==="region" || input[k as keyof FabricInput]===v)}
          onClick={()=>patch({...item.input, region})}>{item.label}</button>)}
      </div>
      <a href="#budget">View cost breakdown ↓</a>
    </div>
    <div className={s.workspace}>
      <section className={s.graph} aria-label="Fabric architecture">
        <FabricDiagram sku={"F"+input.cu} region={regionLabel(region)} monthly={q?.monthly ?? null}
          capacity={q?.capacity ?? null} spark={q?.spark ?? null} storage={q?.storage ?? null} licenses={q?.licenses ?? null} dr={q?.dr ?? null} extra={q ? input.extra : null} />
        <div className={s.source}>
          <span role="status">{loading ? "Looking up Microsoft Fabric rates…" : active ? "Azure retail · " + dateTime(active.pricedAt) : valid ? "Prices unavailable" : "Check quantities"}</span>
          <button type="button" disabled={loading||busy} className="btn quiet" onClick={()=>{clear();setPrevious(active);setRequest(r=>r+1);}}>Refresh prices</button>
        </div>
        {error && !q && <p role="alert" className={s.error}>{error}</p>}
      </section>
      <fieldset disabled={busy} className={s.inputs}>
        <div className={s.row}><h2>Size the workload</h2><button className="text-btn" onClick={()=>patch(pilot)}>Reset</button></div>
        <div className={s.fields}>
          <label>Azure region<select value={region} onChange={e=>patch({region:e.target.value})}>
            {FABRIC_REGIONS.map(id=><option key={id} value={id}>{regionLabel(id)}</option>)}</select></label>
          <label>Capacity SKU<select value={input.cu} onChange={e=>patch({cu:Number(e.target.value)})}>
            {SKUS.map(cu=><option key={cu} value={cu}>F{cu} · {cu} CU</option>)}</select></label>
          <label>Purchase option<select value={input.plan} onChange={e=>patch({plan:e.target.value as FabricInput["plan"]})}>
            {Object.entries(PLANS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
          {number("hours","Active hours / month")}
        </div>
        <p>{Number.isFinite(input.hours) && hoursLabel(input.hours)} · <button type="button" className="text-btn" onClick={()=>patch({hours:730})}>Use 730 h</button></p>
        <div className={s.fields}>
          {number("hot","Hot storage (GB)")}
          {number("spark","Spark autoscale (CU-h)")}
        </div>
        <label className={s.check}><input type="checkbox" checked={input.bcdr} onChange={e=>patch({bcdr:e.target.checked})}/>OneLake disaster recovery (BCDR)</label>
        <details>
          <summary>Other storage and external services</summary>
          <div className={s.fields}>
            {number("cool","Cool storage (GB)")}{number("cold","Cold storage (GB)")}
            {number("cache","KQL cache (GB)")}{number("extra","External budget (USD/mo)")}
          </div>
          <p>Use average billed volumes across all layers. Cache stays outside BCDR. Include gateways, source systems and network charges in the external budget.</p>
        </details>
        <h3>Power BI access</h3>
        <div className={s.fields}>{number("authors","Publishers")}{number("viewers","Read-only viewers")}</div>
        <p>{input.cu>=64 ? "F64+ allows eligible internal viewers to use Fabric Free with the Viewer role." : "Below F64, internal viewers and publishers need qualifying paid licenses."}</p>
        <details ref={licenseDetails}>
          <summary>Existing licenses and Pro price</summary>
          <div className={s.fields}>
            {number("coveredAuthors","Covered publishers")}{number("coveredViewers","Covered viewers")}{number("pro","Pro per seat (USD/mo)")}
          </div>
          <p>Count people once. Remove eligible Pro, PPU or E5 users from new purchases. The default is the <a href={proSource}>US Pro list price</a> paid yearly. Replace it with your own price.</p>
        </details>
        {!valid && <p className={s.error} role="alert">Use nonnegative whole units, 0–744 hours and at most two decimals for prices. Covered seats cannot exceed the population. Check each field’s limit.</p>}
      </fieldset>
    </div>
    <section className={s.budget} id="budget">
      <div className={s.row}><h2>Cost breakdown</h2><span>USD · {regionLabel(region)}</span></div>
      {q && active ? <>
        <div className={s.summary} aria-live="polite">
          <div><span>Monthly estimate</span><b data-monthly={q.monthly}>{money(q.monthly)}</b></div>
          <div><span>Annual run rate</span><b>{money(q.annual)}</b></div>
          <div><span>{q.term ? "Full "+q.term+"-month CU commitment" : "Budgeted capacity"}</span>
            <b>{q.term ? money(q.commitment) : (input.cu*input.hours).toLocaleString(settings.locale)+" CU-h"}</b></div>
        </div>
        {prior && <p role="status" className={s.change}>Before {money(prior.monthly)} · Now {money(q.monthly)} · Change {money(q.monthly-prior.monthly)} per month</p>}
        <div className={s.lines} role="list" aria-label="Monthly cost details">
          {q.lines.map(line=><div key={line.key} role="listitem"><strong>{line.label}</strong><span><QuoteFormula parts={formulaParts(line, input.hours, q.term)} currency="USD" /></span><b>{money(line.monthly)}</b></div>)}
        </div>
        <p>Shared capacity covers Data Factory, Spark on the pool, Warehouse, Direct Lake and Power BI compute. Only enter separately billed autoscale CU-hours. BCDR replaces the primary storage rate for protected tiers. It adds {money(q.dr)} per month here.</p>
        <p>New Pro seats include {q.publishers.toLocaleString(settings.locale)} publishers and {q.viewers.toLocaleString(settings.locale)} viewers. Seat prices and the external budget are assumptions. Azure rates may be cached for up to six hours. Totals use unrounded charges.</p>
        <h3>Compare capacity costs</h3>
        <div className={s.plans}>
          {(Object.keys(PLANS) as (keyof typeof PLANS)[]).map(plan=>
            <button key={plan} type="button" aria-pressed={input.plan===plan} disabled={busy} onClick={()=>patch({plan})}>
              {PLANS[plan]}<strong>{money(q.alternatives[plan])} / mo</strong>
              <span>{plan==="payg" ? input.hours+" active hours" : "Break-even at "+Math.ceil(q.alternatives[plan]/(active.payg*input.cu))+" h/mo"}</span>
            </button>)}
        </div>
        <p>Reservations cover the entire selected CU count. Their commitment continues through pauses and is already included in the monthly total. Pausing can incur settlement charges for smoothed work. Check overages and validate capacity with measured peaks.</p>
        <div className={s.quote}>
          <label>Quote name<input maxLength={140} value={name} disabled={busy} onChange={e=>{clear();setName(e.target.value);}}/></label>
          {saved ? <a className="btn primary" href={"/s/"+encodeURIComponent(saved)}>Open saved quote</a> :
            <button className="btn primary" disabled={busy||!name.trim()} onClick={()=>void save()}>{busy ? "Checking rates…" : "Save quote"}</button>}
          <button className="btn quiet" onClick={()=>exportBudget(input,active,q)}>Download CSV</button>
        </div>
        {!saved && <p>Sign in to save to a private what-if sheet. Saving rechecks Azure prices. You can create a read-only link after saving.</p>}
        {notice && <p role="status" className={s.change}>{notice}</p>}
        {error && <p role="alert" className={s.error}>{error}</p>}
        {saved && <div className={s.sharing}>
          {link ? <><input aria-label="Read-only quote link" readOnly value={window.location.origin+"/shared/"+link} onFocus={e=>e.target.select()}/>
            <button className="btn quiet" onClick={async () => {
              try {
                await navigator.clipboard.writeText(window.location.origin+"/shared/"+link);
                setNotice("Read-only link copied.");
              } catch { setNotice("Select the link to copy it manually."); }
            }}>Copy link</button></> :
            <span>Anyone with the link can view this sheet and future edits for 90 days.</span>}
          <button className="btn quiet" disabled={busy} onClick={()=>void share()}>{link ? "Revoke link" : "Create read-only link"}</button>
        </div>}
      </> : <p>{loading ? "Fetching regional rates…" : "Resolve the rate or workload issue above to see the breakdown."}</p>}
    </section>
  </>;
}
