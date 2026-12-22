"use client";

import { CurrencyReview } from "./currency-review";
import { useEffect, useRef, useState } from "react";
import { regionLabel } from "@/lib/azure/regions";
import { calculateFabric, fabricGroups, fabricRegionFromUrl, incompleteFabricMessage, isFabricCurrency, isFabricRegion, missingFabricRates, missingProPrice, pilot, planKeys, PLANS, scenarios, SKUS, validFabricInput, type FabricInput, type FabricLine, type FabricRates } from "@/lib/fabric/engine";
import { fabricField, type FabricQuantity } from "@/lib/fabric/inputs";
import { CostField, CostHelpToggle } from "./cost-field";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";
import { useDisplayFormat, useFormatProfile } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { fabricCsv, proSource } from "@/lib/fabric/csv";
import type { BillingPart } from "@/lib/pricing/basis";
import { QuoteFormula } from "./quote-display";
import { api } from "./api";
import { FabricControls, FabricRecovery } from "./fabric-controls";
import { FabricPractices, FabricRegionNote } from "./fabric-practices";
import { FabricDiagram } from "./fabric-diagram";
import s from "./fabric.module.css";

const returnKey = "meridian.fabric.quote";
const hoursLabel = (hours: number) => hours === 730 ? "Always on · 730 h average" : hours === 176 ? "22 days × 8 hours" : hours === 0 ? "Paused all month" : hours + " active hours";

function exportBudget(input: FabricInput, rates: FabricRates) {
  const data = fabricCsv(input, rates);
  const href = URL.createObjectURL(new Blob(["\ufeff",data], {type:"text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = href;
  link.download = "Meridian-Fabric-F" + input.cu + "-" + input.region + "-" + (input.currency ?? "USD") + ".csv";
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
    case "pro": return !quantity ? ["No new seats required"] : !rate ? [quantity, " new seats · Enter a seat price"] : [quantity, " new seats × ", { rate }, "/month"];
    case "extra": return ["Monthly budget · ", { rate }];
    default: return [quantity, " GB × ", { rate }, "/GB-month"];
  }
}

function converted(value: number, factor: number) {
  const amount = Number((value * factor).toFixed(2));
  // A positive assumption smaller than the smallest supported entry needs review.
  return value > 0 && amount === 0 ? NaN : amount;
}

function updateRegionUrl(region: string, currency: CurrencyCode) {
  const next = new URL(window.location.href);
  if (region) next.searchParams.set("region", region);
  next.searchParams.set("currency", currency);
  window.history.replaceState(window.history.state, "", next);
}

type Reply = {rates?:FabricRates; error?:string; code?:string; sheetId?:string};
export function FabricCalculator() {
  const { money: formatMoney, dateTime, settings } = useDisplayFormat();
  const profileLoading = useFormatProfile()?.status === "loading";
  const [currency, setCurrency] = useState<CurrencyCode>("USD");
  // Keep the original amounts across round trips. Only manual costs use FX.
  const assumptions = useRef<{pro:number;extra:number} | null>({pro:pilot.pro, extra:pilot.extra});
  const [factor, setFactor] = useState(1);
  const [before, setBefore] = useState<FabricInput>();
  const money = (value: number, empty?: string) => chargeLabel(value, currency, formatMoney, empty);
  const [input, setInput] = useState<FabricInput>(pilot);
  const [ready,setReady] = useState(false);
  const [scenarioVersion, setScenarioVersion] = useState(0);
  const initialized = useRef(false);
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
  useEffect(() => {
    if (initialized.current || profileLoading) return;
    initialized.current = true;
    const params = new URLSearchParams(window.location.search);
    const requested = fabricRegionFromUrl(params);
    const code = params.get("currency")?.toUpperCase();
    setCurrency(isFabricCurrency(code) ? code : settings.currency);
    setInput({...pilot,region:requested});
    setReady(true);
    try {
      const raw = sessionStorage.getItem(returnKey);
      if (!raw) return;
      sessionStorage.removeItem(returnKey);
      const draft = JSON.parse(raw);
      if (validFabricInput(draft.input) && typeof draft.name === "string" && Date.now() - draft.at < 1800000) {
        setInput(draft.input); setName(draft.name);
        const code = draft.input.currency ?? "USD";
        setCurrency(code);
        assumptions.current = null;
        updateRegionUrl(draft.input.region, code);
        setNotice("Your draft is back. Review the latest rates and choose Save quote when ready.");
      }
    } catch { /* A visitor can use the calculator with browser storage blocked. */ }
  }, [profileLoading, settings.currency]);

  useEffect(() => {
    if (!ready) return;
    if (!isFabricRegion(region)) {
      setLoading(false);
      setError("The link needs one valid Azure region. Choose a region to calculate this estimate.");
      return;
    }
    const controller = new AbortController();
    const refresh = currentRequest.current !== request;
    currentRequest.current = request;
    setLoading(true);
    setError("");
    const task = refresh
      ? api<Reply>("/api/fabric", {method:"POST", body:JSON.stringify({region, currency, refresh:true}), signal:controller.signal})
      : api<Reply>("/api/fabric?region="+encodeURIComponent(region)+(currency==="USD" ? "" : "&currency="+currency), {signal:controller.signal});
    void task.then(data => {
      if (controller.signal.aborted) return;
      const card = data.rates;
      if (!card || card.region !== region || (card.currency ?? "USD") !== currency) throw new Error();
      const fx = currency === "USD" ? 1 : card.unitsPerUsd;
      if (!fx || !Number.isFinite(fx) || fx < 0) throw new Error();
      const base = assumptions.current;
      setFactor(fx);
      if (base) {
        setInput(prev => (prev.currency ?? "USD") === currency ? prev : {
          ...prev, currency, pro:converted(base.pro, fx), extra:converted(base.extra, fx),
        });
      }
      setRates(card);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setRates(undefined);
        const message = reason instanceof Error ? reason.message : "";
        setError(message === incompleteFabricMessage(region) || message === RETAIL_LIMITS.lookup.message ||
          message === RETAIL_LIMITS.quote.message ? message :
          "Azure rates are unavailable for " + regionLabel(region) + " in " + currency + ". Refresh prices or choose a different currency.");
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  },[region,request,ready,currency]);

  // Restored quotes keep their own currency until a valid rate has arrived.
  useEffect(() => {
    if (!assumptions.current && rates && (input.currency ?? "USD") === currency) {
      assumptions.current = { pro:input.pro / factor, extra:input.extra / factor };
    }
  }, [rates, input, currency, factor]);

  const valid = validFabricInput(input);
  const converting = (input.currency ?? "USD") !== currency;
  const regional = rates && rates.region === region && (rates.currency ?? "USD") === currency &&
    !loading && !converting ? rates : undefined;
  const unavailable = regional ? missingFabricRates(regional) : [];
  const missing = regional && valid ? missingFabricRates(regional,input) : [];
  const active = valid && !missing.length ? regional : undefined;
  const q = active ? calculateFabric(input,active) : undefined;
  const partial = !!q?.unpricedSeats;
  const prior = previous?.region === region && (previous.currency ?? "USD") === currency && !converting && valid && !missingFabricRates(previous,input).length ? calculateFabric(input,previous) : undefined;
  function clear() { setNotice(""); setPrevious(undefined); setSaved(""); setLink(""); }
  function changeCurrency(code: CurrencyCode) {
    if (!assumptions.current) {
      assumptions.current = { pro:input.pro / factor, extra:input.extra / factor };
    }
    clear(); setBefore(undefined); setLoading(true); setError(""); setRates(undefined);
    setCurrency(code);
    updateRegionUrl(region, code);
  }
  function patch(values: Partial<FabricInput>) {
    clear();
    if (values.region === undefined) setBefore(undefined);
    for (const key of ["pro", "extra"] as const) {
      if (values[key] !== undefined && assumptions.current) assumptions.current[key] = values[key] / factor;
    }
    if (values.region !== undefined && values.region !== region) {
      setRates(undefined); setLoading(true); setError("");
      updateRegionUrl(values.region, currency);
    } else if (rates) setError("");
    setInput(prev=>({...prev,...values}));
  }
  const scenario = scenarios.find(item => Object.entries(item.input).every(([key,value]) =>
    key === "region" || input[key as keyof FabricInput] === (key === "pro" ? converted(item.input.pro, factor) : value)
  ))?.label;
  function applyScenario(example: FabricInput) {
    clear();
    setBefore(valid ? input : undefined);
    assumptions.current = {pro:example.pro, extra:example.extra};
    setScenarioVersion(v => v + 1);
    setInput({ ...example, region, currency:input.currency, pro:converted(example.pro, factor) });
  }
  function number(key: FabricQuantity) {
    const value = input[key];
    const { max, step, ...field } = fabricField(key, input);
    return <CostField {...field} key={key + scenarioVersion + (input.currency ?? "USD")} id={"fabric-input-" + key} onPick={raw => patch({ [key]: Number(raw) })}>
      <input type="number" min={0} max={max} step={step} required inputMode={step === 1 ? "numeric" : "decimal"}
        value={Number.isFinite(value) ? value : ""} onChange={e => patch({ [key]: e.target.valueAsNumber })} />
    </CostField>;
  }

  async function save() {
    if (!q || partial || !active || !name.trim() || busy) return;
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
      if (res.status===409 && data.rates?.region === region && (data.rates.currency ?? "USD") === currency) {
        setPrevious(active);setRates(data.rates);
        setFactor(data.rates.unitsPerUsd ?? 1);
        setNotice("Azure rates changed. Review the updated charges before saving again.");
        return;
      }
      if (data.code === "incomplete_meters") setRates(undefined);
      if (!res.ok || !data.sheetId) throw new Error(data.error || "Unable to confirm the save. Check your connection and try again.");
      setSaved(data.sheetId);setNotice("Your quote is saved privately.");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to confirm the save."); }
    finally { setBusy(false); }
  }
  async function share() {
    if (!saved || partial || busy) return;
    setBusy(true);setError("");
    try {
      if (link) {
        await api("/api/sheets/"+encodeURIComponent(saved)+"/links/"+encodeURIComponent(link), {method:"DELETE"});
        setLink("");setNotice("Read-only link revoked.");
      } else {
        const record = await api<{token:string}>("/api/sheets/"+encodeURIComponent(saved)+"/links",{method:"POST",body:"{}"});
        setLink(record.token);setNotice("Link created. Anyone with the link can view this quote and future edits for 90 days.");
      }
    } catch { setError("Check the sharing settings on your saved quote before trying again."); }
    finally {setBusy(false);}
  }

  return <div data-cost-section>
    <div className={s.scenarios}>
      <div role="group" aria-label="Example workloads" aria-describedby="fabric-example-help">
        {scenarios.map(item => <button type="button" key={item.label} disabled={busy}
          aria-pressed={item.label === scenario}
          onClick={()=>applyScenario(item.input)}>{item.label}</button>)}
      </div>
      <label className={s.currency}>Quote currency
        <select value={currency} disabled={busy} aria-describedby="fabric-currency-help"
          onChange={e => changeCurrency(e.target.value as CurrencyCode)}>
          {CURRENCIES.map(code => <option value={code} key={code}>{code}</option>)}
        </select>
      </label>
      <CostHelpToggle />
      <a href="#budget">View cost breakdown ↓</a>
    </div>
    <p id="fabric-example-help" className={s.scenarioHelp}>Choose a starting point. Pilot uses F4 for 176 hours, Department uses F16 all month and Enterprise uses F64 with OneLake recovery. Switching examples resets quantities and assumptions. Your region and currency stay the same.</p>
    <p className={s.scenarioHelp} id="fabric-currency-help">Azure rates, exports and saved quotes use {currency}. Changing currency converts your Pro seat price and external budget using an estimated exchange rate. Review both before saving.</p>
    <div className={s.workspace}>
      <section className={s.graph} aria-label="Fabric architecture">
        <FabricDiagram input={valid ? input : undefined} before={before} scenario={scenario} currency={currency} sku={"F"+input.cu} region={region ? regionLabel(region) : "Choose a region"} monthly={q?.monthly ?? null}
          unpricedSeats={q?.unpricedSeats}
          capacity={q?.capacity ?? null} spark={q?.spark ?? null} storage={q?.storage ?? null} licenses={q?.licenses ?? null} dr={q?.dr ?? null} extra={q ? input.extra : null} />
        <div className={s.source}>
          <span role="status">{loading ? "Looking up Microsoft Fabric rates…" : active ? "Azure retail · " + dateTime(active.pricedAt) : !region ? "Select a region" : valid ? "Prices unavailable" : "Check quantities"}</span>
          <button type="button" disabled={loading||busy||!region} className="btn quiet" onClick={()=>{clear();setPrevious(active);setRequest(r=>r+1);}}>Refresh prices</button>
        </div>
        <FabricRegionNote region={region} cu={input.cu}/>
        {error && !q && <p role="alert" className={s.error}>{error}</p>}
        {!!missing.length && <p role="alert" className={s.error}>This estimate needs verified rates for {missing.join(", ")}. Change the workload or choose another region to see a total.</p>}
      </section>
      <fieldset disabled={busy} className={s.inputs} aria-labelledby="fabric-workload">
        <div className={s.row}><h2 id="fabric-workload">Size the workload</h2><button type="button" className="text-btn" onClick={()=>applyScenario(pilot)}>Reset</button></div>
        <div className={s.fields}>
          <CostField label="Azure region" help="Choose where the capacity runs. This sets regional rates in the selected quote currency."
            example="Switch from Canada Central to East US to compare rates for the same workload.">
            <select value={region} onChange={e=>patch({region:e.target.value})}>
              {!region && <option value="" disabled>Choose a region</option>}
              {fabricGroups.map(group=><optgroup key={group.geography} label={group.geography}>
                {group.regions.map(item=><option key={item.id} value={item.id}>{item.name}{item.access && " · "+item.access}</option>)}
              </optgroup>)}
            </select>
          </CostField>
          <CostField label="Capacity SKU" help="The F number is the size of one shared pool in capacity units (CU)."
            example="F4 running for 8 hours provides 32 CU-hours.">
            <select value={input.cu} onChange={e=>patch({cu:Number(e.target.value)})}>
              {SKUS.map(cu=><option key={cu} value={cu}>F{cu} · {cu} CU</option>)}
            </select>
          </CostField>
          <CostField label="Purchase option" help="Pay for active hours or reserve the full capacity for a term."
            example="A one-year reservation costs one twelfth of the term price per month, even while paused.">
            <select value={input.plan} onChange={e=>patch({plan:e.target.value as FabricInput["plan"]})}>
              {(Object.keys(PLANS) as (keyof typeof PLANS)[]).map(id=>{
                const disabled = regional?.[planKeys[id]] === null;
                return <option key={id} value={id} disabled={disabled}>{PLANS[id]}{disabled && " · unavailable"}</option>;
              })}
            </select>
          </CostField>
          {number("hours")}
          {number("hot")}
          {number("spark")}
        </div>
        <p>Verify <a href="https://learn.microsoft.com/en-us/fabric/admin/region-availability">Fabric workload availability</a> and your tenant’s region before deployment.</p>
        {!!unavailable.length && <p role="status">The {regionLabel(region)} rate card is incomplete. Unavailable prices include {unavailable.join(", ")}. Only estimates with all required prices can be saved.</p>}
        {Number.isFinite(input.hours) && <p>{hoursLabel(input.hours)} · <button type="button" className="text-btn" onClick={()=>patch({hours:730})}>Use 730 h</button></p>}
      </fieldset>
    </div>
    <fieldset disabled={busy || converting || (loading && !rates)} id="fabric-external" className={s.moreInputs} aria-labelledby="fabric-storage-title">
      <h2 id="fabric-storage-title">Other storage and external services</h2>
      <p>Use average billed volumes across all layers. Budget separately for gateways, private networking, source systems, monitoring, extra transactions and overages.</p>
      <div className={s.fields}>
        {number("cool")}{number("cold")}{number("cache")}{number("extra")}
        <CostField label="OneLake disaster recovery" help="Compare the cost of replicating data to a paired region. Verify BCDR availability separately."
          example="500 GB of hot data uses the protected rate once. KQL cache keeps its regular rate.">
          <select value={input.bcdr ? "paired" : "standard"} onChange={e=>patch({ bcdr: e.target.value === "paired" })}>
            <option value="standard">No geo-replication</option>
            <option value="paired">Include OneLake BCDR</option>
          </select>
        </CostField>
      </div>
      <a href="#fabric-recovery">Compare recovery costs and check region pairing →</a>
    </fieldset>
    <fieldset disabled={busy || converting || (loading && !rates)} id="fabric-access" className={s.moreInputs} aria-labelledby="fabric-access-title">
      <h2 id="fabric-access-title">Power BI access</h2>
      <p>{input.cu>=64 ? "F64+ allows eligible internal viewers to use Fabric Free with the Viewer role." : "Below F64, internal viewers and publishers need qualifying paid licenses."} Count each person once and check existing Pro, PPU or E5 coverage.</p>
      <div className={s.fields}>
        {number("authors")}{number("coveredAuthors")}{number("viewers")}{number("coveredViewers")}{number("pro")}
      </div>
      <p>Check the <a href={proSource}>US Pro list price</a> for annual billing and replace the example with your own price.</p>
      {input.coveredAuthors > input.authors && <p className={s.error} role="alert">Covered publishers cannot exceed {input.authors}. Review publisher counts.</p>}
      {input.coveredViewers > input.viewers && <p className={s.error} role="alert">Covered viewers cannot exceed {input.viewers}. Review viewer counts.</p>}
      {q && partial && <p role="status" className={s.change}>Partial estimate. The subtotal excludes {q.unpricedSeats} new Pro {q.unpricedSeats === 1 ? "seat" : "seats"}. {missingProPrice}</p>}
    </fieldset>
    {!valid && region && <p className={s.error} role="alert">Use nonnegative whole units, 0–744 hours and at most two decimals for prices. Check each field’s limit.</p>}
    <section className={s.budget} id="budget">
      <div className={s.row}><h2>Cost breakdown</h2><span>{currency} · {region ? regionLabel(region) : "Choose a region"}</span></div>
      {q && active ? <>
        <div className={s.summary} aria-live="polite">
          <div><span>{partial ? "Monthly subtotal" : "Monthly estimate"}</span><b data-monthly={q.monthly}>{money(q.monthly)}</b></div>
          <div><span>{partial ? "Annual subtotal" : "Annual run rate"}</span><b>{money(q.annual)}</b></div>
          <div><span>{q.term ? "Full "+q.term+"-month CU commitment" : "Budgeted capacity"}</span>
            <b>{q.term ? money(q.commitment) : (input.cu*input.hours).toLocaleString(settings.locale)+" CU-h"}</b></div>
        </div>
        {!partial && <CurrencyReview key={currency} from={currency} rows={[
          ["Monthly estimate", q.monthly], ["Annual run rate", q.annual],
          ...q.lines.map(line => [line.label + " / month", line.monthly] as [string, number]),
        ]}/>}
        {partial && <p role="status" id="fabric-seat-warning" className={s.change}>These subtotals exclude {q.unpricedSeats} unpriced Power BI Pro {q.unpricedSeats === 1 ? "seat" : "seats"}. {missingProPrice} <a href="#fabric-access">Review Power BI access</a></p>}
        {prior && <p role="status" className={s.change}>{partial && "Subtotal · "}Before {money(prior.monthly)} · Now {money(q.monthly)} · Change {formatMoney(q.monthly-prior.monthly, currency)} per month</p>}
        <div className={s.lines} role="list" aria-label="Monthly cost details">
          {q.lines.map(line=><div key={line.key} role="listitem"><strong>{line.label}</strong><span><QuoteFormula parts={formulaParts(line, input.hours, q.term)} currency={currency} /></span>
            <b>{money(line.monthly, line.key === "payg" ? "Paused" : line.key === "pro" ? partial ? "Needs price" : "No added cost" : "Not added")}</b></div>)}
        </div>
        <p>Shared capacity covers Data Factory, Spark on the pool, Warehouse, Direct Lake and Power BI compute. Only enter separately billed autoscale CU-hours. BCDR replaces the primary storage rate for protected tiers. {q.dr ? <>It adds {money(q.dr)} per month here.</> : "This quote has no additional BCDR charge."}</p>
        <p>New Pro seats include {q.publishers.toLocaleString(settings.locale)} publishers and {q.viewers.toLocaleString(settings.locale)} viewers. Seat prices and the external budget are assumptions. Azure rates may be cached for up to six hours. Totals use unrounded charges.</p>
        <h3>Compare capacity costs</h3>
        <div className={s.plans}>
          {(Object.keys(PLANS) as (keyof typeof PLANS)[]).map(plan=>{
            const amount = q.alternatives[plan];
            return <button key={plan} type="button" aria-pressed={input.plan===plan} disabled={busy || amount === null} onClick={()=>patch({plan})}>
              {PLANS[plan]}<strong>{amount === null ? "Price unavailable" : amount === 0 ? "Paused" : money(amount)+" / mo"}</strong>
              {amount !== null && <span>{plan==="payg" ? input.hours+" active hours" : "Break-even at "+Math.ceil(amount/(active.payg*input.cu))+" h/mo"}</span>}
            </button>;
          })}
        </div>
        <p>Reservations cover the entire selected CU count. Their commitment continues through pauses and is already included in the monthly {partial ? "subtotal" : "total"}. Pausing can incur settlement charges for smoothed work. Check overages and validate capacity with measured peaks.</p>
        <div className={s.quote}>
          <CostField label="Quote name" className={s.quoteName} help="Include the workload, capacity and region so you can find the saved estimate."
            example="Sales reporting · F16 · Canada Central">
            <input maxLength={140} value={name} disabled={busy} onChange={e=>{clear();setName(e.target.value);}}/>
          </CostField>
          {saved && !partial ? <a className="btn primary" href={"/s/"+encodeURIComponent(saved)}>Open saved quote</a> :
            <button className="btn primary" aria-describedby={partial ? "fabric-seat-warning" : undefined} disabled={busy||partial||!name.trim()} onClick={()=>void save()}>{busy ? "Checking rates…" : "Save quote"}</button>}
          <button className="btn quiet" aria-describedby={partial ? "fabric-seat-warning" : undefined} disabled={partial} onClick={()=>exportBudget(input,active)}>Download CSV</button>
        </div>
        {partial ? <p><a href="#fabric-access">Review the Pro seat price or coverage</a> to enable saving, sharing and CSV export.</p>
          : !saved && <p>Sign in to save a private quote. Saving rechecks Azure prices. You can create a read-only link after saving.</p>}
        {notice && <p role="status" className={s.change}>{notice}</p>}
        {error && <p role="alert" className={s.error}>{error}</p>}
        {saved && !partial && <div className={s.sharing}>
          {link ? <><input aria-label="Read-only quote link" readOnly value={window.location.origin+"/shared/"+link} onFocus={e=>e.target.select()}/>
            <button className="btn quiet" onClick={async () => {
              try {
                await navigator.clipboard.writeText(window.location.origin+"/shared/"+link);
                setNotice("Read-only link copied.");
              } catch { setNotice("Select the link to copy it manually."); }
            }}>Copy link</button></> :
            <span>Anyone with the link can view this quote and future edits for 90 days.</span>}
          <button className="btn quiet" disabled={busy} onClick={()=>void share()}>{link ? "Revoke link" : "Create read-only link"}</button>
        </div>}
      </> : <p>{loading ? "Fetching regional rates…" : "Resolve the rate or workload issue above to see the breakdown."}</p>}
    </section>
    <FabricPractices input={input} valid={valid}/>
    <FabricRecovery input={input} rates={active} busy={busy} apply={bcdr=>patch({bcdr})} />
    <FabricControls quote={q} region={region} />
  </div>;
}
