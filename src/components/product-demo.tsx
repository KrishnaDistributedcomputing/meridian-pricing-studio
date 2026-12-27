"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { validPrices, chapters, choices, demoCsv, demoHash, demoQuote, initialDemo, readDemo, type Scenario } from "@/lib/product-demo";
import { AI_MODELS } from "@/lib/ai/cost";
import { pilot } from "@/lib/fabric/engine";
import { regionLabel } from "@/lib/azure/regions";
import type { DemoPrices } from "@/lib/demo-rates";
import snapshot from "@/lib/demo-retail-snapshot.json";
import { DemoImport } from "./demo-import";
import { BillingDemo } from "./billing-demo";
import dynamic from "next/dynamic";
import type { GuidedModel } from "./costing-demo";
const CostingDemo=dynamic(()=>import("./costing-demo").then(m=>m.CostingDemo));
import { CostField } from "./cost-field";
import { Icon } from "./calculator/icons";
import s from "./product-demo.module.css";

const number = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rate = (n:number) => n.toLocaleString("en-US",{maximumFractionDigits:8});
const stamp = (n:string) => new Date(n).toLocaleString("en-CA",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"})+" UTC";
const mini = AI_MODELS.find(m=>m.id==="gpt-5-mini")!;
const instructions = [
  "A support team uses virtual desktops to work on customer cases. Select a service to see its role and monthly budget, then build the estimate step by step.",
  "Try four Standard_D4s_v5 Linux VMs in Canada Central. Each has one P10 Premium SSD (LRS). Change the hours to model a single shift, or use your Azure Pricing Calculator export.",
  "Open Compare costs. Switch between the two plans and try a shorter schedule in the previous step. The disk stays provisioned either way.",
  "Each case generates one summary using GPT-5 mini. Send half through Batch if those summaries can wait. Compare that with reusing a repeated prompt prefix.",
  "Choose a Fabric capacity and operating schedule. Try F32 and F64 with 475 report viewers. Compare capacity and licence costs together.",
  "One hundred employees share Windows desktops. Set their busiest simultaneous session count and a tested number of sessions per host.",
  "Assume an even distribution across three zones. Take the largest zone offline and check whether everyone can reconnect.",
  "One summary represents one attempted case. Set the resolution rate and choose how quickly demand reaches the full monthly volume.",
  "Fetch current Microsoft prices for the same quantities. Review the difference before applying the rates. If prices are unchanged, the totals will match.",
  "Review the charges and download a dated estimate. Shared links check Azure prices again when opened.",
];

function PracticeMap({ q }: { q: ReturnType<typeof demoQuote> }) {
  const [node, setNode] = useState(1);
  const items = [
    { title: "AVD", icon: "vm", price: q.desktops, detail: "Agents open the case app from a pooled desktop. The budget includes profiles, access, operations and a reserve." },
    { title: "Case app", icon: "app", price: q.application, detail: q.workbook ? "The applied Azure Pricing Calculator export replaces the app servers and disks." : "Application VMs handle case updates. Each has a persistent OS disk. Network and database charges are outside this exercise." },
    { title: "AI notes", icon: "sheet", price: q.ai.monthly, detail: "The app requests a summary for each case. Input, cached input and output tokens use separate meters." },
    { title: "Fabric", icon: "monitor", price: q.fabric.monthly, detail: "The app exports case metrics to OneLake for reporting. The budget includes capacity, storage and Power BI seats." },
  ];
  return <div className={s.map}>
    <div className={s.scene}>
      <svg viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true">
        <defs><marker id="demo-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
          <path d="M0 0L6 3L0 6Z" fill="#64e5ef"/>
        </marker></defs>
        {["M132 110H238","M350 110C410 110 387 55 460 55","M350 110C410 110 387 165 460 165"].map(d=>
          <g key={d}><path d={d} fill="none" stroke="#64e5ef" strokeWidth="3" markerEnd="url(#demo-arrow)"/>
          <path d={d} className={s.stream} fill="none" stroke="#fff" strokeWidth="4" pathLength="100" strokeDasharray="4 96"/></g>)}
      </svg>
      {items.map(({title,icon}, i)=><button type="button" key={title} aria-pressed={node===i}
        onClick={()=>setNode(i)}><Icon name={icon} size={28}/>{title}</button>)}
    </div>
    <div className={s.detail} aria-live="polite"><b>{items[node].title} · {usd(items[node].price)}/mo</b> {items[node].detail}</div>
  </div>;
}

export function ProductDemo({models}:{models:GuidedModel[]}) {
  // Loading the Calculator view never requests retail prices or exposes a private estimate.
  const [tour, setTour] = useState<"billing"|"retail"|"costing">("billing");
  useEffect(() => {
    function followLink() {
      const hash = window.location.hash;
      setTour(hash === "#costing" ? "costing" : hash && hash !== "#calculator" ? "retail" : "billing");
    }
    followLink();
    window.addEventListener("hashchange", followLink);
    return () => window.removeEventListener("hashchange", followLink);
  }, []);
  function switchDemo(hash: string) {
    window.location.hash = hash;
    window.scrollTo(0, 0);
  }
  if (tour==="costing") return <CostingDemo models={models}/>;
  if (tour==="billing") return <BillingDemo onTour={() => switchDemo(demoHash("design", initialDemo))}/>;
  return <RetailTour onBilling={() => switchDemo("#calculator")}/>;
}

function RetailTour({onBilling}: {onBilling: () => void}) {
  const [state, setState] = useState({ index: 0, values: initialDemo });
  const [outage, setOutage] = useState(false);
  const [share, setShare] = useState("");
  const [copied, setCopied] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const budget = useRef<HTMLDivElement>(null);
  const { index, values: v } = state;
  const [id, , heading, url] = chapters[index];
  const [original,setOriginal] = useState<DemoPrices|null>(null);
  const [proposal,setProposal] = useState<DemoPrices|null>(null);
  const [applied,setApplied] = useState(false);
  const [offline,setOffline] = useState(false);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState("");
  const [workbook,setWorkbook] = useState<number|null>(null);
  const request = useRef<AbortController|null>(null);
  async function lookup(refresh:boolean) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(()=>controller.abort(),50000);
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/demo/prices",{method:refresh?"POST":"GET",cache:"no-store",signal:controller.signal});
      const data = await res.json();
      if (controller !== request.current) return;
      if (!res.ok || !validPrices(data) || (refresh && data.source !== "live")) throw Error();
      if (refresh) {setProposal(data);setApplied(false);}
      else {setOriginal(data);setOffline(false);}
    } catch {
      if (controller === request.current) setError("Azure could not confirm every required price. Try again in a minute.");
    } finally {
      window.clearTimeout(timeout);
      if (controller === request.current) setBusy(false);
    }
  }
  useEffect(()=>{
    void lookup(false);
    return ()=>{request.current?.abort();request.current=null;};
  },[]);
  const last = index === chapters.length - 1;
  useEffect(() => {
    function load() {
      setState(readDemo(window.location.hash)); setOutage(false); setShare(""); setWorkbook(null);
    }
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, []);

  if (!original) return <main className={s.tour}>
    <div className={s.tag}>Interactive demo · Retail example</div>
    <h1>Build a support centre estimate</h1>
    <section className={s.panel}>
      <h2>Retail example</h2>
      <button className="btn" type="button" onClick={onBilling}>Use a Calculator export</button>
      <p>Canada Central · Linux D4s v5 and P10 disks · USD</p>
      {busy ? <p role="status">Checking Microsoft Azure prices for compute, storage, AI, Fabric and desktops…</p> :
        <><p role="alert">{error}</p>
          <div className={s.actions}>
            <button className="btn primary" type="button" onClick={()=>void lookup(false)}>Retry Azure prices</button>
            <button className="btn" type="button" onClick={()=>{
              setOriginal(snapshot as DemoPrices);setOffline(true);setError("");
            }}>Use Azure snapshot from {stamp(snapshot.fetchedAt)}</button>
          </div></>}
    </section>
  </main>;
  const prices = applied && proposal ? proposal : original;
  const q = demoQuote(v,prices,workbook);
  const before = demoQuote(v,original,workbook);
  const after = proposal ? demoQuote(v,proposal,workbook) : null;
  const bookActive = workbook !== null;
  function reset(){
    request.current?.abort();request.current=null;setBusy(false);setError("");
    setProposal(null);setApplied(false);setWorkbook(null);open(0,initialDemo);
  }

  function open(next: number, values = v, navigate = true) {
    setState({ index: next, values });
    setShare(""); setCopied(false);
    window.history.replaceState(null, "", demoHash(chapters[next][0], values));
    if (navigate) {
      setOutage(false);
      requestAnimationFrame(() => {
        title.current?.focus({ preventScroll: true });
        budget.current?.scrollIntoView({ block: "start" });
      });
    }
  }
  function change(patch: Partial<Scenario>) { open(index, { ...v, ...patch }, false); }
  function choice(key: keyof Scenario, label: string, help: string, example: string, format = number) {
    return <CostField label={label} help={help} example={example}>
      <select className="text-input" disabled={bookActive && (key==="vms" || key==="hours")} value={v[key]} onChange={e=>change({[key]:Number(e.target.value)})}>
        {choices[key].map(n=><option key={n} value={n}>{format(n)}</option>)}
      </select>
    </CostField>;
  }
  async function copy() {
    const link = window.location.origin + "/demo" + demoHash("quote",v);
    setShare(link);
    try { await navigator.clipboard.writeText(link); setCopied(true); }
    catch { setCopied(false); }
  }
  function download() {
    const href = URL.createObjectURL(new Blob(["\ufeff",demoCsv(v,prices,workbook)],{type:"text/csv;charset=utf-8"}));
    const a = document.createElement("a");
    a.href=href; a.download="Meridian-Azure-estimate.csv"; a.click();
    setTimeout(()=>URL.revokeObjectURL(href),30000);
  }
  const month = q.forecast.months[0];
  const required = q.avd.spare + q.zone.additional;
  const extra = demoQuote({...v,spare:required},prices,workbook).monthly - q.monthly;
  const pct = (n:number)=>n+"%";
  return <main className={s.tour}>
    <div className={s.head}>
      <div>
        <div className={s.tag}>Interactive demo · Retail example</div>
        <h1>Build a support centre estimate</h1>
        <p>Canada Central · AI in {regionLabel(prices.aiRegion)} · USD · No sign-in needed</p>
        <p className={s.source} data-demo-source={bookActive ? "mixed" : offline && !applied ? "snapshot" : prices.source}>
          {bookActive && "Application · Azure Pricing Calculator export. Remaining meters · "}
          {offline && !applied ? "Dated Azure snapshot" : prices.source==="live" ? "Live Azure retail" : "Azure retail · cached"} · Oldest price fetched {stamp(prices.fetchedAt)}
        </p>
      </div>
      <div ref={budget} className={s.total} aria-live="polite" aria-atomic="true">
        <span>{bookActive ? "Mixed example · monthly" : "Retail example · monthly"}</span><b data-demo-total="">{usd(q.monthly)}</b>
      </div>
    </div>
    {!bookActive && <div className={s.imported}>
      <span>For a billing estimate, use the full Azure Pricing Calculator export.</span>
      <button className="btn" type="button" onClick={onBilling}>Use a Calculator export</button>
    </div>}
    {workbook != null && <div className={s.imported}>
      <span><strong>Azure Pricing Calculator export · {usd(workbook)}/mo</strong> replaces the application VMs and disks. This amount stays in this tab.</span>
      <button className="btn" type="button" onClick={()=>setWorkbook(null)}>Remove workbook</button>
    </div>}
    <div className={s.layout}>
      <nav className={s.rail} aria-label="Demo chapters">
        {chapters.map(([key, label],i)=><button type="button" key={key} aria-current={i===index?"step":undefined}
          onClick={()=>open(i)}><span>{i+1}</span>{label}</button>)}
      </nav>
      <div className={s.panel}>
        <div className={s.row}>
          <strong>Step {index+1} of {chapters.length}</strong>
          <button type="button" className={s.restart} onClick={reset}>Start over</button>
        </div>
        <progress value={index+1} max={chapters.length} aria-label="Tour progress"/>
        <select className={"text-input "+s.mobile} aria-label="Jump to a demo step" value={index} onChange={e=>open(+e.target.value)}>
          {chapters.map(([key,label],i)=><option key={key} value={i}>{i+1} · {label}</option>)}
        </select>
        <article key={id}>
          <h2 ref={title} tabIndex={-1}>{heading}</h2>
          <p>{instructions[index]}</p>
          {id==="design" && <PracticeMap q={q}/>}
          {id==="retail-calculator" && <>
            <div className={s.sourceBox}>
              <b>Retail comparison</b>
              <p>Meridian uses Microsoft’s <a href="https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/pricing-calculator/" target="_blank" rel="noreferrer">Azure Retail Prices API</a>, the source of Azure Pricing Calculator list prices. The optional comparison below replaces only the application VMs and disks in this example.</p>
            </div>
            <div className={s.fields}>
              {choice("vms","Application VMs","How many copies of the case app run in parallel.","Two servers each need a disk.")}
              {choice("hours","Hours per VM","How long each VM runs per month.","22 days × 8 hours = 176 hours.", n=>n+" h")}
            </div>
            <div className={s.result}><b>{bookActive?"Retail comparison only":"Pay as you go"} · {usd(q.payg+q.disks)}/month</b>
              {v.vms} VMs × {v.hours} h × ${rate(q.hourly)}/h = {usd(q.payg)}. Add {v.vms} P10 disks at ${rate(q.disk)} each.
              {!bookActive && !!v.reserve && " The budget above uses your reservation. Compare both options next."}
            </div>
            <DemoImport monthly={q.payg+q.disks} applied={bookActive} onApply={setWorkbook}/>
          </>}
          {id==="commitment" && <>
            {bookActive && <p>Your workbook total stays fixed. Remove it to choose a retail purchase option.</p>}
            <div className={s.cards}>
              {["Pay as you go","Reserve for one year"].map((item,i)=><button key={item} type="button" disabled={bookActive} aria-pressed={!bookActive && v.reserve===i} onClick={()=>change({reserve:i})}>
                {item}<b>{usd(i?q.reservation:q.payg)}/mo</b>
                <small>{i?usd(12*prices.reservedMonthly)+" per VM spread over 12 months":v.hours+" hours per VM at $"+rate(q.hourly)+"/h"}</small>
              </button>)}
            </div>
            <div className={s.result}><b>{q.payg>q.reservation?"Reservation":"Pay as you go"} costs {usd(Math.abs(q.payg-q.reservation))} less per month</b>
              Compare compute alone. Both choices add {usd(q.disks)} for disks. A reservation still costs the full term if the servers stop.</div>
          </>}
          {id==="ai" && <>
            <div className={s.fields}>
              {choice("calls","Cases per day","Each summary uses 4,000 input and 500 output tokens.","1,000 cases × 30 days = 30,000 requests.")}
              {choice("cached","Cached input","Share of input tokens served from a repeated prefix.","50% means 2,000 cached tokens per request on average.",pct)}
              {choice("batch","Batch requests","Share of summaries that can finish later.","50% sends half through Batch.",pct)}
            </div>
            <div className={s.result}><b>{number(q.ai.monthlyRequests)} summaries · {usd(q.ai.monthly)}/month</b>
              Input {usd(q.ai.input)} + cached input {usd(q.ai.cached)} + output {usd(q.ai.output)}. {regionLabel(prices.aiRegion)} rates per million tokens, in input, cached input and output order.
              {[mini.meters,mini.batch!].map((set,i)=><small key={i} className={s.rateLine}>{i?"Batch":"Standard"} · {[set.input,set.cached!,set.output!].map(key=>"$"+rate(prices.tokens[key])).join(" / ")}</small>)}</div>
          </>}
          {id==="fabric" && <>
            <div className={s.fields}>
              {choice("cu","Capacity","Each F size provides a pool of capacity units.","F4 has 4 units.",n=>"F"+n)}
              {choice("fabricHours","Active hours","Hours the capacity runs in a month.","Use 730 for continuous operation.",n=>n+" h")}
              {choice("viewers","Report viewers","Exclude the two authors already counted.","8 viewers plus 2 authors make 10 people.")}
            </div>
            <div className={s.result}><b>Reporting · {usd(q.fabric.monthly)}/month</b>
              {v.cu} CU × {v.fabricHours} h × ${rate(prices.fabric.payg)}, plus {usd(q.fabric.storage)} for 500 GB and {q.fabric.seats} Pro seats at ${pilot.pro} each (licence assumption).
              {" "}{v.cu>=64?"At F64 or above, the example assumes eligible free viewers. Both authors still need Pro.":"Below F64 this example buys Pro for every viewer and author."}</div>
          </>}
          {id==="avd" && <>
            <div className={s.fields}>
              {choice("peak","Peak sessions","The largest number working at once.","70 of 100 staff online means 70 sessions.")}
              {choice("density","Users per host","Test how many users one VM can support.","70 sessions at 8 per host need 9 VMs.")}
              {choice("spare","Peak spare hosts","Extra machines running at the peak.","One spare adds one host and disk.")}
            </div>
            <div className={s.result}><b>{q.avd.demand} required + {v.spare} spare = {q.avd.hosts} hosts · {usd(q.desktops)}/month</b>
              {number(q.avd.hours)} VM-hours and {number(q.avd.profiles)} GiB of profiles. Azure meters cover the D8s v5 hosts, P10 disks and Azure Files. The budget assumes 20 new licences at CAD 40 each, CAD 300 for shared services, CAD 200 for support, a 15% infrastructure reserve and CAD 5,000 for setup.
              {" "}CAD {number(q.avd.budget)} ÷ {rate(prices.cadPerUsd)} CAD per USD using the East US D2s v5 retail price ratio.</div>
          </>}
          {id==="recovery" && <>
            <div className={s.zones}>
              {[0,1,2].map(i=><div key={i} data-down={outage&&i===0}><span>Zone {i+1}</span>
                <b>{outage&&i===0?"Offline":Math.floor((q.avd.hosts+2-i)/3)+" hosts"}</b></div>)}
            </div>
            <button type="button" className="btn" onClick={()=>setOutage(!outage)}>{outage?"Restore zone 1":"Simulate zone 1 outage"}</button>
            <div className={s.result} role="status">
              <b>{outage?q.zone.remainingSeats:q.avd.hosts*v.density} seats for {v.peak} sessions</b>
              {!outage?"A reconnect needs capacity on a healthy host. This simulation covers desktop compute only."
                : q.zone.deficit ? q.zone.deficit+" seats short. Add "+q.zone.additional+" spares and rebalance for "+usd(extra)+" more per month."
                :"All peak sessions fit on the surviving hosts. Verify storage, network and sign-in separately."}
            </div>
            {outage && q.zone.additional>0 && <button type="button" className="btn" onClick={()=>change({spare:required})}>Add {q.zone.additional} spares and rebalance</button>}
          </>}
          {id==="outcomes" && <>
            <div className={s.fields}>
              {choice("resolved","Cases resolved","Share closed successfully each month.","75% of 1,000 means 750 resolutions.",pct)}
              {choice("ramp","Months to full demand","Only AI usage scales up. Other costs start in full.","A six-month rollout starts at 20% and reaches 100% in month six.")}
            </div>
            <div className={s.bars} aria-label="Monthly cases resolved">{q.forecast.months.map(m=>
              <div key={m.month} style={{height:(100*m.demand/q.ai.monthlyRequests)+"%"}} title={"Month "+m.month+" · "+number(m.outcomes)+" cases"} />)}</div>
            <div className={s.row}><small>Month 1 · {number(month.outcomes)} cases</small><small>Month 12 · {number(q.forecast.months[11].outcomes)} cases</small></div>
            <div className={s.result}><b>{usd(q.forecast.stagedUnit!)} per resolved case</b>
              {usd(q.forecast.staged)} in year one, including {usd(q.setup)} setup, divided by {number(q.forecast.outcomes)} expected resolutions. This counts technology costs only.</div>
          </>}
          {id==="refresh" && <>
            <div className={s.cards}>
              <div>Original budget<b>{usd(before.monthly)}</b><small>{stamp(original.fetchedAt)}</small></div>
              <div>Proposed budget<b>{after ? usd(after.monthly) : "Awaiting refresh"}</b><small>{proposal ? stamp(proposal.fetchedAt) : "Check all Azure meters below"}</small></div>
            </div>
            {bookActive && <p>Refreshing leaves your applied workbook amount unchanged.</p>}
            {!applied && <button type="button" className="btn" disabled={busy} onClick={()=>{setProposal(null);void lookup(true);}}>{busy?"Checking prices…":"Refresh Azure prices"}</button>}
            {error && <p role="alert">{error} Your original estimate is unchanged.</p>}
            {after && <>
              <div className={s.result} role="status"><b>Monthly change · {usd(after.monthly-before.monthly)}</b>
                {applied?"Updated Azure rates applied.":"Original rates still apply."} Usage and budget assumptions stay the same.</div>
              <dl className={s.lines}>{before.lines.map((line,i)=><div key={line.label}>
                <dt>{line.label}</dt><dd>{usd(line.cost)} → {usd(after.lines[i].cost)}</dd>
              </div>)}</dl>
              <button type="button" className="btn" onClick={()=>setApplied(!applied)}>{applied?"Restore original rates":"Apply Azure rates"}</button>
            </>}
          </>}
          {id==="quote" && <>
            <dl className={s.lines}>{q.lines.map(line=><div key={line.label}>
              <dt>{line.label}<small>{line.formula}</small></dt><dd>{usd(line.cost)}</dd>
            </div>)}</dl>
            <div className={s.result}><b>Full month {usd(q.monthly)} · First year {usd(q.forecast.staged)}</b>
              Year one includes {usd(q.setup)} setup and your rollout schedule. Totals use unrounded amounts. {bookActive ? "The CSV includes your workbook amount. Remove the workbook to share a demo link." : "Links include sizing choices only. Prices can change when reopened."}</div>
            <div className={s.actions}><button type="button" className="btn" onClick={download}><Icon name="download"/> Download estimate CSV</button>
              <button type="button" className="btn" disabled={bookActive} onClick={copy}><Icon name="link"/> Copy demo link</button></div>
            {share && <div className={s.share}><span role="status">{copied?"Demo link copied.":"Select and copy this link."}</span>
              <input className="text-input" readOnly aria-label="Shareable demo link" onFocus={e=>e.target.select()} value={share}/></div>}
          </>}
        </article>
        <div className={s.controls}>
          <button type="button" className="btn" disabled={!index} onClick={()=>open(index-1)}><Icon name="back"/> Previous</button>
          {last?<Link className="btn primary" href="/calculator">Open calculator <Icon name="arrow"/></Link>:
            <button type="button" className="btn primary" onClick={()=>open(index+1)}>Next step <Icon name="arrow"/></button>}
        </div>
        <div className={s.caption}>Planning estimate before tax. No changes are saved to your account. <Link href={url}>{id === "outcomes" ? "Open calculator, then choose Outcomes" : id === "quote" ? "Open saved estimates" : id === "refresh" ? "Open calculator estimates" : "Open " + chapters[index][1].toLowerCase() + " in Meridian"}{["retail-calculator","outcomes","refresh","quote"].includes(id) && " (sign-in required)"}</Link></div>
      </div>
    </div>
  </main>;
}
