"use client";

import { useEffect, useMemo, useState } from "react";
import { EstimateCurrency } from "@/components/estimate-currency";
import { asCurrency, withCurrency } from "@/lib/cost-models/currency";
import { sampleModel, suggestion, exampleCurrency } from "@/lib/cost-models/walkthrough";
import type { CurrencyCode } from "@/lib/pricing/types";
import { ModelRegions } from "@/components/model-regions";
import { locate, locationQuery, moved, placement, type Placement } from "@/lib/cost-models/regions";
import { regionLabel } from "@/lib/azure/regions";
import type { NetworkPlan } from "@/lib/architecture/network/types";
import dynamic from "next/dynamic";
import { OperationsMap } from "@/components/operations-map";
import { ArchitectureScenario } from "@/components/architecture-scenario";
import { extraComponents, matchesQuote } from "@/lib/architecture/comparison";
import { chargeLabel, zeroMeterLabel } from "@/lib/architecture/charge-label";
import { snapshotDay } from "@/lib/architecture/snapshot";
import { controlInputs, modelReturnKey } from "@/lib/cost-models/controls";
import type { FlowProfile } from "@/lib/architecture/flow-profile";
import type { Runbook } from "@/lib/architecture/runbooks/types";
import type { TrafficRoute } from "@/lib/architecture/routes";
import g from "@/components/operating-guide.module.css";
import { DesignMap } from "@/components/design-map";
import type { designBudget } from "@/lib/architecture/catalog";
import type { componentCosts } from "@/lib/architecture/costs";
import { QuoteFormula } from "@/components/quote-display";
import { useDisplayFormat } from "@/lib/display-client";
import { calculatorPath } from "@/lib/calculator-links";
import type { CostModel, ModelQuote, ModelResult } from "@/lib/cost-models/types";
import { apiProfiles, apiUsage, defaultApiProfile } from "@/lib/cost-models/serverless";
import s from "../architectures.module.css";

export function Share({ url }: { url: string }) {
  const [state, setState] = useState<"ready" | "copied" | "manual">("ready");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch { setState("manual"); }
  }
  return <>
    <button type="button" className="btn" onClick={copy}><span aria-live="polite">{state === "copied" ? "Link copied" : "Copy public link"}</span></button>
    {state === "manual" && <input aria-label="Public architecture link" className="text-input" readOnly value={url} autoFocus onFocus={e => e.target.select()} onClick={e => e.currentTarget.select()} />}
  </>;
}

type ModelProps = {
  profileData: FlowProfile;
  network: NetworkPlan;
  nodes: ReturnType<typeof componentCosts>;
  lines: ReturnType<typeof designBudget>["lines"];
  route: TrafficRoute;
  book: Runbook;
  model: CostModel;
  batch: number;
  url: string;
};

const ExpressRouteDesign = dynamic(() => import("@/components/expressroute-design").then(m => m.ExpressRouteDesign));
const ProviderCosts = dynamic(() => import("@/components/expressroute-provider").then(m => m.ProviderCosts));

export function Model({ profileData, network, nodes, lines, model: reference, batch, url, book, route }: ModelProps) {
  const [location, setLocation] = useState<CostModel>();
  const [sample, setSample] = useState(false);
  const [choice, setChoice] = useState<CurrencyCode>();
  const model = useMemo(()=>sampleModel(location ?? reference, sample),[location,reference,sample]);
  const regional = moved(reference, model);
  const query = linksFor(model, choice);
  function linksFor(next: CostModel, code?: CurrencyCode) {
    let result = locationQuery(reference,next);
    if (sample) result += (result ? "&" : "?")+"sample=about";
    return code ? withCurrency(result,code) : result;
  }
  const { money, rate, date, dateTime, settings } = useDisplayFormat();
  const currency = choice ?? settings.currency;
  const amount = (value: number, zero?: string) => chargeLabel(value, currency, money, zero);
  const [selected, select] = useState<number | null>(null);
  const [load, setLoad] = useState(() => ({values:model.inputs.map(i=>i.initial),refresh:false}));
  const [resultQuote, setQuote] = useState<ModelQuote>();
  const quote = (resultQuote?.currency ?? "USD") === currency ? resultQuote : undefined;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const serverless = model.id === "serverless-api";
  const values = load.values;
  const custom = values.length !== model.inputs.length || reference.inputs.some((item,i)=>item.initial!==values[i]);
  const extended = values.length > model.inputs.length;
  const profile = serverless ? apiProfiles.findIndex(p=>!extended && p.values.every((n,i)=>n===values[i])) : -1;
  const customize = "/?model=" + model.id + (profile >= 0 && apiProfiles[profile].id !== defaultApiProfile.id ? "&profile=" + apiProfiles[profile].id : "") + "#cost-models";
  const usage = serverless ? apiUsage(values) : null;
  const roles=lines.map(line=>line.role);
  function change(quantities:number[], refresh = false) {
    setError("");
    setNotice("");
    setQuote(undefined);
    select(null);
    setLoad({values:quantities,refresh});
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = locate(reference, params.get("region") ?? undefined, params.get("secondaryRegion") ?? undefined);
    const narrated = params.get("sample")==="about" && !!exampleCurrency(reference.id);
    setSample(narrated);
    setChoice(asCurrency(params.get("currency")) ?? (narrated ? exampleCurrency(reference.id) : undefined));
    setLoad({values:sampleModel(reference,narrated).inputs.map(input=>input.initial),refresh:false});
    setLocation(next ?? reference);
    if (!next) setError("This link has an invalid Azure region. Select a region to price the design.");
  }, [reference]);
  function chooseCurrency(code: CurrencyCode) {
    if(code===currency) return;
    change(values);
    setChoice(code);
    window.history.replaceState(window.history.state,"",window.location.pathname+linksFor(model,code)+window.location.hash);
  }
  function relocate({region, secondaryRegion}:Placement) {
    const next = locate(reference, region, secondaryRegion);
    if (!next) return;
    change(values);
    setLocation(next);
    window.history.replaceState(window.history.state,"",window.location.pathname+linksFor(next,choice)+window.location.hash);
  }
  function save(next: ModelQuote) {
    try {
      sessionStorage.setItem(modelReturnKey,JSON.stringify({id:model.id,...placement(model),currency,name:model.title,controls:next.values.length>model.inputs.length,
        values:next.values,share:false,at:Date.now()}));
      window.location.assign("/?model="+model.id+query.replace("?", "&")+"#cost-models");
    } catch { setNotice("Allow tab storage to transfer this scenario. The current CSV is also available."); }
  }
  function apply(next:ModelQuote) {
    change(next.values);
    setQuote(next);
    setNotice("Updated the diagram and bill with your proposed quantities. Use Review to save or share to keep this quote.");
    window.location.hash="assumptions";
  }

  useEffect(() => {
    if (quote) {
      const ttl=Date.parse(quote.pricedAt)+6*3600000-Date.now();
      const timer=setTimeout(()=>{setQuote(undefined);setError("Prices have expired. Refresh prices to continue.");},Math.max(0,ttl));
      return ()=>clearTimeout(timer);
    }
    if (!location || error) return;
    const controller = new AbortController();
    const id = model.id;
    async function request() {
      let result: ModelResult | undefined;
      if (regional || custom || load.refresh || currency!=="USD") {
        const response = await fetch("/api/cost-models", {
          method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, currency, ...placement(model), values, refresh:load.refresh, ...(extended?{controls:true}:{}) }),
        });
        result = await response.json();
        if (!response.ok) {
          if (!controller.signal.aborted) setError(result?.error || "Unable to check this region. Retry or select a different region.");
          return;
        }
      } else {
        const response=await fetch("/api/cost-models?batch="+batch+"&id="+encodeURIComponent(id),{signal:controller.signal});
        const payload=await response.json();
        if (!response.ok) {
          if (!controller.signal.aborted) setError(payload.error || "Could not retrieve prices. Retry shortly.");
          return;
        }
        result=payload.results?.find((item:ModelResult)=>item.id===id);
      }
      if (controller.signal.aborted) return;
      if (result?.error) {setError(result.error);return;}
      const next=result?.quote;
      if (!matchesQuote(next,model,values,lines.map(l=>l.role),currency)) throw new Error("Incomplete rates");
      setQuote(next);
    }
    void request().catch(() => {
      if (!controller.signal.aborted) setError("Current rates unavailable. Retry before using these costs.");
    });
    return () => controller.abort();
  }, [currency, model, batch, load, quote, custom, extended, values, lines, error, location, regional]);

  const charges = new Map(quote?.lines.map(item => [item.architectureRole, item]));
  const extra=extraComponents(values,model,roles);
  const additions=extra.map(({role,component},i)=>({
    role,component,node:nodes.length+i,service:charges.get(role)?.service ?? "",region:charges.get(role)?.region ?? "",
    monthly:0,group:"Protection and recovery",basis:"",pillar:component==="Recovery copy"?"Reliability":component==="Audit logs"?"Operational Excellence":"Security",
    area:component==="Recovery copy"||component==="Audit logs"?"Management":"Security",
  }));
  const rows = [...lines,...additions].map(line => {
    const priced = charges.get(line.role);
    const label = "label" in line ? String(line.label) : line.role;
    return { ...line, label, priced, monthly: priced?.monthly ?? line.monthly, zeroLabel: zeroMeterLabel(priced?.usageParts) };
  });
  const display = !!quote || (currency==="USD" && !regional && !custom && !error);
  function componentTitle(name: string) {
    if (model.id === "ai-ptu" && name === "50 provisioned units") return values[0] + " provisioned units";
    if (model.id === "windows-migration" && name.startsWith("Defender for ")) return "Defender for " + (values[0] + values[1] + 3) + " VMs";
    if (model.id === "canada-dr" && regional) return name.replace(/^Central /, "Primary ").replace(/^East /, "Standby ");
    return name;
  }
  const liveNodes = [...nodes,...extra.map(item=>({label:item.component,icon:item.icon,parent:item.parent,monthly:null}))].map((node,i)=>{
    const meters = display ? rows.filter(line => line.node === i).map(line => ({
      role: line.priced?.role ?? line.label, region: line.priced ? regionLabel(line.priced.region) : line.region,
      usage: line.priced?.usage ?? line.basis, detail: line.priced?.detail, monthly: line.monthly,
      usageParts: line.priced?.usageParts, zeroLabel: line.zeroLabel,
    })) : [];
    return {
      ...node, label: componentTitle(node.label), meters,
      zeroLabel: meters.every(m => m.zeroLabel === meters[0]?.zeroLabel) ? meters[0]?.zeroLabel : undefined,
      monthly: meters.length ? meters.reduce((sum, meter) => sum + meter.monthly, 0) : null,
    };
  });
  const shown = selected === null ? rows : rows.filter(line => line.node === selected);
  const total = quote?.monthly ?? rows.reduce((sum, line) => sum + line.monthly, 0);
  const largest = liveNodes.reduce((a, b) => (a.monthly ?? 0) >= (b.monthly ?? 0) ? a : b);
  const checking = !error && !quote;
  const label = quote ? (quote.source==="cache" ? "Azure retail · cached" : "Azure retail") :
    display ? date(snapshotDay(model.id))+" snapshot · "+regionLabel(reference.region) : "Awaiting prices";
  return <>
    <header className={s.feature}>
      <div className={s.intro}>
        <h1>{model.title}</h1>
        <p>{model.purpose}</p>
        <EstimateCurrency value={currency} onChange={chooseCurrency}/>
        {model.id==="expressroute" && <small>Changing currencies clears manual provider fees. Enter carrier quotes in {currency}.</small>}
        <ModelRegions model={model} reference={reference} verified={!!quote} change={relocate}/>
        {(regional || error) && <button className={s.link} type="button" onClick={()=>relocate(reference)}>Restore example regions</button>}
        {error && <p role="alert">{error}</p>}
        <div className={s.actions}>
          {custom && profile<0 ? <button type="button" className="btn primary" disabled={!quote} onClick={()=>quote && save(quote)}>Review to save or share</button> :
            <a className="btn primary" href={customize.replace("#",query.replace("?", "&")+"#")}>Customize, save or share</a>}
          {model.id===model.templateId ? <a className="btn" href={calculatorPath(model.id)}>{custom || regional ? "Open reference calculator" : "Open in calculator"}</a> :
            <a className="btn" href={"/architectures/"+model.templateId+query}>View full deployment</a>}
          <Share key={model.id+query} url={url+query} />
        </div>
      </div>
      <aside className={s.budget} aria-live="polite">
        <span>{label} · {currency}</span>
        {display ? <>
          <div><b data-live-total={quote?.monthly} data-currency={currency}>{amount(total)}</b>{total !== 0 && " per month"}</div>
          <div data-live-annual={quote?.annual}>{amount(quote?.annual ?? total * 12)} for 12 identical months</div>
          {usage && usage.callsM > 0 && total > 0 && <div>{rate(total / usage.callsM, currency, 3)} per million calls</div>}
        </> : <div>{checking ? "Calculating…" : "No verified total"}</div>}
        {quote && <small>Oldest rate · {dateTime(quote.pricedAt)}</small>}
      </aside>
    </header>
    <nav className={g.quick} aria-label="Architecture sections">
      {model.id === "expressroute" && <><a href="#expressroute-connection">Enterprise failover</a><a href="#expressroute-runbook">Site Recovery</a><a href="#expressroute-peering">Priced connection</a><a href="#provider-costs">Provider fees</a></>}
      <a href="#operations">Architecture map</a><a href="#reference-design">Reference design</a><a href="#costs">Cost breakdown</a><a href="#scenario">Compare changes</a>
      <a href="#security">Security</a><a href="#audit">Auditing</a><a href="#governance">Governance</a><a href="#recovery">HA and DR</a>
    </nav>
    {model.id === "expressroute" && <ExpressRouteDesign circuits={values[0]} billingZone={values[5]}/>}
    <section id="operations" className={g.anchor} aria-label="Architecture and trust boundaries">
      {network.update && <div className={g.reference} id="reference-design">
        <div><strong>{network.update.title}</strong><span>{network.update.change}</span></div>
        <a href="#control-plan">Compare control costs ↓</a>
      </div>}
      <OperationsMap currency={currency} profile={profileData} network={network}
        ingestion={display && rows.some(row => row.service === "Log Analytics")} model={model} book={book} route={route} nodes={liveNodes} onSelect={select} priceLabel={label}/>
    </section>
    <section className={s.inputs+" "+g.anchor} id="assumptions">
      <div className={s.subhead}>
        <h2>Workload assumptions</h2>
        {serverless && <div role="group" aria-label="Traffic profile" className={s.categories}>
          {apiProfiles.map(({ name }, i) => <button type="button" key={name} aria-pressed={profile === i}
            onClick={() => { if (profile !== i) change(apiProfiles[i].values); }}>{name}</button>)}
        </div>}
        {(values.length!==model.inputs.length || model.inputs.some((item,i)=>item.initial!==values[i])) && <button type="button" className="btn" onClick={()=>change(model.inputs.map(item=>item.initial))}>Reset design</button>}
        <button type="button" disabled={checking} className="btn" onClick={() => change(values, !error || load.refresh)}>
          {checking ? "Checking prices…" : error && !load.refresh ? "Retry missing prices" : "Refresh prices"}
        </button>
      </div>
      <dl>{[...model.inputs,...(extended?controlInputs:[])].map(({ label }, i) => <div key={label}><dt>{label}</dt><dd>{values[i].toLocaleString(settings.locale)}</dd></div>)}</dl>
      {notice && <p role="status">{notice}</p>}
      <p>{custom && <strong>Starting assumptions · </strong>}{model.assumptions[0]}</p>
      {custom && <p>Applied quantities above and the itemized bill supersede the starting example. The public link opens the {sample ? "walkthrough" : "original"} starting quantities in the selected regions. Use the quote workflow to share your changes.</p>}
      <p><strong>Scope and exclusions</strong> · {model.assumptions[1]}</p>
      {usage && <p>At this volume, {usage.callsM.toLocaleString(settings.locale)}M calls generate {usage.eventsM.toLocaleString(settings.locale)}M events and {usage.gbSeconds.toLocaleString(settings.locale)} GB-seconds of execution time per month. The reference calculator starts with the {defaultApiProfile.name} profile.</p>}
      {display && total > 0 && <p><strong>Largest component</strong> · {largest.label} · {amount(largest.monthly!)} per month ({(100 * largest.monthly! / total).toFixed(1)}% of the total).</p>}
      <a className={s.link} href={"/demo?model="+model.id+query.replace("?", "&")+"#costing"}>Try the costing demo for this design →</a>
      <a className={s.link} href="#scenario">Edit quantities and price optional controls ↓</a>
    </section>
    <section>
      <p className={s.explanation}>Select a component to inspect its charges. <a href="https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices">Microsoft Azure retail rates</a> can be cached for up to six hours. Totals use unrounded amounts and exclude taxes and negotiated discounts.</p>
      <DesignMap route={route} designId={model.id} nodes={liveNodes} selected={selected} onSelect={n => select(n === selected ? null : n)} currency={currency} />
      <div id="costs" className={s.subhead+" "+g.anchor}>
        <h2 aria-live="polite">{selected === null ? "Cost by component" : liveNodes[selected].label}</h2>
        {selected !== null && <button className={s.link} type="button" onClick={() => select(null)}>Show all components</button>}
      </div>
      {display && <table className={s.costs} aria-label={currency==="USD" ? "Monthly costs in US dollars" : "Monthly costs in "+currency}>
        <thead><tr><th scope="col">Service, sizing and calculation</th><th scope="col">Component</th><th scope="col">WAF pillar / CAF focus</th><th scope="col">Monthly {currency}</th></tr></thead>
        <tbody>{shown.map(line => <tr key={line.role}>
          <th scope="row">{line.priced?.role ?? line.label}
            <small>{line.priced?.service ?? line.service} · {line.priced ? regionLabel(line.priced.region) : line.region} · {line.priced?.detail ?? line.basis}</small>
            {line.priced && <>
              <small>{line.priced.commitment}</small>
              <small className={s.formula}><QuoteFormula parts={line.priced.usageParts} currency={currency} fallback={line.priced.usage} /></small>
            </>}
          </th>
          <td>{liveNodes[line.node].label}</td>
          <td>{line.pillar} / {line.area}</td>
          <td data-charge={line.priced?.monthly}>{amount(line.monthly, line.zeroLabel)}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={3}>{selected === null ? "Monthly estimate" : "Component subtotal"} · {currency}</th>
          <td>{amount(selected === null ? total : shown.reduce((sum, line) => sum + line.monthly, 0))}</td></tr></tfoot>
      </table>}
    </section>
    {model.id === "expressroute" && <ProviderCosts key={currency} currency={currency} circuits={values[0]} billingZone={values[5]} quote={quote} region={regionLabel(model.region)} />}
    <ArchitectureScenario key={[currency, model.id, model.region, model.secondaryRegion, ...values].join("/")} applied={values} current={quote} update={network.update} scenario={suggestion(model.id,sample,book.scenario)}
      model={model} roles={roles} apply={apply} save={save} />
  </>;
}
