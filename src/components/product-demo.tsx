"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cadPerUsd, chapters, choices, demoCsv, demoHash, demoQuote, initialDemo, readDemo, type Scenario } from "@/lib/product-demo";
import { CostField } from "./cost-field";
import { Icon } from "./calculator/icons";
import s from "./product-demo.module.css";

const number = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const instructions = [
  "A support team uses virtual desktops to work on customer cases. Select a service to see its role and monthly budget, then build the estimate step by step.",
  "In Cost modeling, add Virtual Machines and choose the size, OS and attached disk. Try four Linux D4s v5 servers, then cut their hours to a single shift.",
  "Open Compare costs. Switch between the two plans and try a shorter schedule in the previous step. The disk stays provisioned either way.",
  "Each case generates one summary using GPT-5 mini. Send half through Batch if those summaries can wait. Compare that with reusing a repeated prompt prefix.",
  "Choose a Fabric capacity and operating schedule. Try F32 and F64 with 475 report viewers. Compare capacity and licence costs together.",
  "One hundred employees share Windows desktops. Set their busiest simultaneous session count and a tested number of sessions per host.",
  "Assume an even distribution across three zones. Take the largest zone offline and check whether everyone can reconnect.",
  "One summary represents one attempted case. Set the resolution rate and choose how quickly demand reaches the full monthly volume.",
  "In a saved estimate, choose Refresh Azure pricing. Preview an example change to the app VM and disk rates, then decide whether to use it.",
  "Review the charges. Download a practice CSV or copy a link that opens this exact scenario. Use the live tools for a customer quote.",
];

function PracticeMap({ q }: { q: ReturnType<typeof demoQuote> }) {
  const [node, setNode] = useState(1);
  const items = [
    { title: "AVD", icon: "vm", price: q.desktops, detail: "Agents open the case app from a pooled desktop. The budget includes profiles, access, operations and a reserve." },
    { title: "Case app", icon: "app", price: q.compute + q.disks, detail: "Application VMs handle case updates. Each has a persistent OS disk. Network and database charges are outside this exercise." },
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

export function ProductDemo() {
  const [state, setState] = useState({ index: 0, values: initialDemo });
  const [outage, setOutage] = useState(false);
  const [share, setShare] = useState("");
  const [copied, setCopied] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const budget = useRef<HTMLDivElement>(null);
  const { index, values: v } = state;
  const [id, , heading, url] = chapters[index];
  const q = demoQuote(v);
  const before = demoQuote({ ...v, refreshed: 0 });
  const after = demoQuote({ ...v, refreshed: 1 });
  const last = index === chapters.length - 1;
  useEffect(() => {
    function load() { setState(readDemo(window.location.hash)); setOutage(false); setShare(""); }
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, []);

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
      <select className="text-input" value={v[key]} onChange={e=>change({[key]:Number(e.target.value)})}>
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
    const href = URL.createObjectURL(new Blob(["\ufeff",demoCsv(v)],{type:"text/csv;charset=utf-8"}));
    const a = document.createElement("a");
    a.href=href; a.download="Meridian-practice-quote.csv"; a.click();
    setTimeout(()=>URL.revokeObjectURL(href),30000);
  }
  const month = q.forecast.months[0];
  const required = q.avd.spare + q.zone.additional;
  const extra = demoQuote({...v,spare:required}).monthly - q.monthly;
  const pct = (n:number)=>n+"%";
  return <main className={s.tour}>
    <div className={s.head}>
      <div>
        <div className={s.tag}>Interactive product demo</div>
        <h1>Build a support centre estimate</h1>
        <p>Canada Central · Sample rates in USD · No sign-in needed</p>
      </div>
      <div ref={budget} className={s.total} aria-live="polite" aria-atomic="true">
        <span>Full monthly budget</span><b data-demo-total="">{usd(q.monthly)}</b>
      </div>
    </div>
    <div className={s.layout}>
      <nav className={s.rail} aria-label="Demo chapters">
        {chapters.map(([key, label],i)=><button type="button" key={key} aria-current={i===index?"step":undefined}
          onClick={()=>open(i)}><span>{i+1}</span>{label}</button>)}
      </nav>
      <div className={s.panel}>
        <div className={s.row}>
          <strong>Step {index+1} of {chapters.length}</strong>
          <button type="button" className={s.restart} onClick={()=>open(0,initialDemo)}>Start over</button>
        </div>
        <progress value={index+1} max={chapters.length} aria-label="Tour progress"/>
        <select className={"text-input "+s.mobile} aria-label="Jump to a demo step" value={index} onChange={e=>open(+e.target.value)}>
          {chapters.map(([key,label],i)=><option key={key} value={i}>{i+1} · {label}</option>)}
        </select>
        <article key={id}>
          <h2 ref={title} tabIndex={-1}>{heading}</h2>
          <p>{instructions[index]}</p>
          {id==="design" && <PracticeMap q={q}/>}
          {id==="calculator" && <>
            <div className={s.fields}>
              {choice("vms","Application VMs","How many copies of the case app run in parallel.","Two servers each need a disk.")}
              {choice("hours","Hours per VM","How long each VM runs per month.","22 days × 8 hours = 176 hours.", n=>n+" h")}
            </div>
            <div className={s.result}><b>Pay as you go · {usd(q.payg+q.disks)}/month</b>
              {v.vms} VMs × {v.hours} h × ${q.hourly}/h = {usd(q.payg)}. Add {v.vms} P10 disks at {usd(q.disk)} each.
              {!!v.reserve && " The budget above uses your reservation. Compare both options next."}
            </div>
          </>}
          {id==="commitment" && <>
            <div className={s.cards}>
              {["Pay as you go","Reserve for one year"].map((item,i)=><button key={item} type="button" aria-pressed={v.reserve===i} onClick={()=>change({reserve:i})}>
                {item}<b>{usd(i?q.reservation:q.payg)}/mo</b>
                <small>{i?"$1,200 per VM spread over 12 months":v.hours+" hours per VM at $"+q.hourly+"/h"}</small>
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
              Input {usd(q.ai.input)} + cached input {usd(q.ai.cached)} + output {usd(q.ai.output)}. Sample prices per million tokens are $0.25, $0.025 and $2. Batch uses half those rates.</div>
          </>}
          {id==="fabric" && <>
            <div className={s.fields}>
              {choice("cu","Capacity","Each F size provides a pool of capacity units.","F4 has 4 units.",n=>"F"+n)}
              {choice("fabricHours","Active hours","Hours the capacity runs in a month.","Use 730 for continuous operation.",n=>n+" h")}
              {choice("viewers","Report viewers","Exclude the two authors already counted.","8 viewers plus 2 authors make 10 people.")}
            </div>
            <div className={s.result}><b>Reporting · {usd(q.fabric.monthly)}/month</b>
              {v.cu} CU × {v.fabricHours} h × $0.18, plus {usd(q.fabric.storage)} for 500 GB and {q.fabric.seats} Pro seats at $14.
              {" "}{v.cu>=64?"At F64 or above, the example assumes eligible free viewers. Both authors still need Pro.":"Below F64 this example buys Pro for every viewer and author."}</div>
          </>}
          {id==="avd" && <>
            <div className={s.fields}>
              {choice("peak","Peak sessions","The largest number working at once.","70 of 100 staff online means 70 sessions.")}
              {choice("density","Users per host","Test how many users one VM can support.","70 sessions at 8 per host need 9 VMs.")}
              {choice("spare","Peak spare hosts","Extra machines running at the peak.","One spare adds one host and disk.")}
            </div>
            <div className={s.result}><b>{q.avd.demand} required + {v.spare} spare = {q.avd.hosts} hosts · {usd(q.desktops)}/month</b>
              {number(q.avd.hours)} VM-hours and {number(q.avd.profiles)} GiB of profiles. The AVD guide includes 20 new licences, support and a 15% infrastructure reserve.
              {" "}CAD {number(q.avd.budget)} ÷ {cadPerUsd.toFixed(2)} CAD per USD.</div>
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
              <div>Original budget<b>{usd(before.monthly)}</b><small>VM $0.214/h · Disk $19.71/mo</small></div>
              <div>Proposed budget<b>{usd(after.monthly)}</b><small>VM $0.20/h · Disk $18/mo</small></div>
            </div>
            <div className={s.result} role="status"><b>Monthly reduction · {usd(before.monthly-after.monthly)}</b>
              Usage is unchanged. {v.reserve?"The reserved VM price stays fixed. Only disks change.":"Both compute and disk rates change."} {v.refreshed?"Updated sample rates applied.":"Original rates still apply."}</div>
            <button type="button" className="btn" onClick={()=>change({refreshed:v.refreshed?0:1})}>{v.refreshed?"Restore original rates":"Apply sample rates"}</button>
          </>}
          {id==="quote" && <>
            <dl className={s.lines}>{q.lines.map(line=><div key={line.label}>
              <dt>{line.label}<small>{line.formula}</small></dt><dd>{usd(line.cost)}</dd>
            </div>)}</dl>
            <div className={s.result}><b>Full month {usd(q.monthly)} · First year {usd(q.forecast.staged)}</b>
              Year one includes {usd(q.setup)} setup and your rollout schedule. Totals use unrounded amounts. Your demo link contains only the sample choices and opens an editable copy.</div>
            <div className={s.actions}><button type="button" className="btn" onClick={download}><Icon name="download"/> Download practice CSV</button>
              <button type="button" className="btn" onClick={copy}><Icon name="link"/> Copy demo link</button></div>
            {share && <div className={s.share}><span role="status">{copied?"Demo link copied.":"Select and copy this link."}</span>
              <input className="text-input" readOnly aria-label="Shareable demo link" onFocus={e=>e.target.select()} value={share}/></div>}
          </>}
        </article>
        <div className={s.controls}>
          <button type="button" className="btn" disabled={!index} onClick={()=>open(index-1)}><Icon name="back"/> Previous</button>
          {last?<Link className="btn primary" href="/calculator">Open calculator <Icon name="arrow"/></Link>:
            <button type="button" className="btn primary" onClick={()=>open(index+1)}>Next step <Icon name="arrow"/></button>}
        </div>
        <div className={s.caption}>Practice only. No changes are saved to your account. <Link href={url}>{id === "outcomes" ? "Open calculator, then choose Outcomes" : id === "quote" ? "Open saved sheets" : id === "refresh" ? "Open calculator estimates" : "Open " + chapters[index][1].toLowerCase() + " in Meridian"}{["calculator","outcomes","refresh","quote"].includes(id) && " (sign-in required)"}</Link></div>
      </div>
    </div>
  </main>;
}
