import Link from "next/link";
import { LEARN } from "@/lib/learn-links";
import s from "./estimate-workflow.module.css";

type Choice = {id:string; name:string};
type Props = {
  blocked:boolean;
  onStart:()=>void;
  onDiagram:(selection:string)=>void;
  selection:string;
  choose:(value:string)=>void;
  groups:{label:string; choices:Choice[]; type:"quote"|"template"}[];
};

function Picture({step}:{step:1|2|3}) {
  return <div className={s.picture} aria-hidden="true">
    <svg width="60" height="48" viewBox="0 0 60 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      {step===1 ? <>
        <path d="M5 13 25 3l20 10-20 10z" fill="currentColor" fillOpacity=".12"/>
        <path d="M5 13v21l20 10 20-10V13M25 23v21M15 8l20 10v8"/>
        <circle cx="45" cy="32" r="11" className={s.disc}/><path d="M40 32h10m-5-5v10"/>
      </> : step===2 ? <>
        <rect x="9" y="3" width="33" height="42" rx="5"/>
        <rect x="15" y="9" width="21" height="8" rx="1" fill="currentColor" fillOpacity=".12"/>
        <path d="M16 24h3m6 0h3m6 0h2m-20 7h3m6 0h3m-12 7h3m6 0h3"/>
        <circle cx="44" cy="33" r="11" className={s.disc}/><path d="m39 33 3.5 3.5L49 30"/>
      </> : <>
        <path d="M30 15v8M11 31v-8h38v8M30 23v8"/>
        {[[22,3],[3,31],[22,31],[41,31]].map(([x,y])=>
          <rect x={x} y={y} key={x+"-"+y} width="16" height="13" rx="3" fill="currentColor" fillOpacity=".13"/>)}
      </>}
    </svg>
    <span>Step {step}</span>
  </div>;
}

export function EstimateWorkflow({blocked, onStart, onDiagram, selection, choose,groups}:Props) {
  return <section aria-label="How Azure costing works" className={s.workflow}>
    <ol>
      <li>
        <Picture step={1}/>
        <h2>Estimate by service</h2>
        <p>Choose a service and SKU, then add quantities and hours. Meridian builds a preliminary estimate with a monthly cost for each line.</p>
        <div className={s.actions}>
          <button type="button" className="btn primary" disabled={blocked} onClick={onStart}>Choose Azure services</button>
          <a href="#workloads">Use a workload</a>
        </div>
      </li>
      <li>
        <Picture step={2}/>
        <h2>Check Microsoft pricing</h2>
        <p>Use the SKU checklist to rebuild your estimate in Azure Pricing Calculator. Apply your agreement, then export the Excel file. Your invoice depends on actual usage.</p>
        <div className={s.actions}>
          <a className="btn" href={LEARN.calculator.href} target="_blank" rel="noopener noreferrer">Azure Pricing Calculator ↗</a>
          <Link href="/estimates">Upload Excel</Link>
        </div>
      </li>
      <li>
        <Picture step={3}/>
        <h2>Generate a diagram</h2>
        <p>Map your quote or start from a workload. Review supporting services before adding their costs.</p>
        <select aria-label="Architecture to diagram" className="text-input" disabled={blocked} value={selection} onChange={e=>choose(e.target.value)}>
          <option value="">Select a quote or workload</option>
          {groups.filter(g=>g.choices.length).map(g=><optgroup key={g.label} label={g.label}>
            {g.choices.map(item=><option key={item.id} value={g.type+":"+item.id}>{item.name}</option>)}
          </optgroup>)}
        </select>
        <div className={s.actions}>
          <button className="btn" type="button" disabled={blocked||!selection} onClick={()=>onDiagram(selection)}>Generate diagram</button>
          {selection.startsWith("template:") && <small>Creates a new quote</small>}
        </div>
      </li>
    </ol>
  </section>;
}
