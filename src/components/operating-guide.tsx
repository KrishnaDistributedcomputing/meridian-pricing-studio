"use client";

import { useId, useState } from "react";
import type { Runbook, Control } from "@/lib/architecture/runbooks/types";
import { assessDrill, queries } from "@/lib/architecture/drill";
import s from "./operating-guide.module.css";

function Checklist({ items, proof }: { items: Control[]; proof: string }) {
  return <div className={s.rows}>{items.map(([label, action, evidence]) =>
    <article key={label}><h3>{label}</h3><p>{action}</p><p><b>{proof}</b>{evidence}</p></article>)}</div>;
}

function AuditQueries() {
  const [index, choose] = useState(0);
  const [notice, setNotice] = useState("");
  const query = queries[index];
  return <section className={s.queries}>
    <h3>Investigate in Log Analytics</h3>
    <p>Run these KQL examples in your workspace. Meridian does not connect to tenant logs. Limit access to sensitive identifiers, set retention by table and test evidence retrieval with the audit owner.</p>
    <div role="group" aria-label="Audit queries" className={s.tabs}>{queries.map((q,i) =>
      <button key={q.label} type="button" aria-pressed={index === i} onClick={() => {choose(i);setNotice("");}}>{q.label}</button>)}</div>
    <p>{query.setup}</p>
    <div className={s.code}>
      <div><b>{query.table}</b><button type="button" onClick={async () => {
        try {await navigator.clipboard.writeText(query.code);setNotice("Query copied.");}
        catch {setNotice("Select and copy the query below.");}
      }}>Copy KQL</button></div>
      <span role="status">{notice}</span>
      <pre tabIndex={0} aria-label={query.label+" query"}><code>{query.code}</code></pre>
    </div>
    <nav className={s.quick} aria-label="Microsoft logging guidance">
      <a href="https://learn.microsoft.com/en-us/azure/azure-monitor/platform/diagnostic-settings">Configure diagnostics ↗</a>
      <a href={"https://learn.microsoft.com/en-us/azure/azure-monitor/reference/tables/"+query.table.toLowerCase()}>{query.table} schema ↗</a>
      <a href="#control-costs">Price additional logs ↑</a>
    </nav>
  </section>;
}

const recoveryFields = [
  ["Downtime target (RTO)", "Maximum time the owner allows to restore service."],
  ["Data loss target (RPO)", "Maximum amount of recent data the owner can afford to lose, in minutes."],
  ["Measured downtime", "Count minutes from the interruption to the first successful business transaction."],
  ["Measured data loss", "Count minutes from the last recovered write to the interruption. Enter 0 only if you verified no loss."],
];
const targets = [0, 5, 15, 30, 60, 120, 240, 480, 720, 1440];

export function RecoveryTest() {
  const id = useId();
  const [custom, setCustom] = useState([false,false]);
  const [minutes,setMinutes] = useState(["","","",""]);
  const result = assessDrill(minutes);
  const describe = (value:number) => value > 0 ? value+" min over target" : value === 0 ? "at target" : -value+" min within target";
  return <div className={s.exercise}>
    <h3>Did the recovery drill meet its targets?</h3>
    <p>Select your approved recovery targets, then enter your actual test results in whole minutes. These values stay on this page.</p>
    <div className={s.grid}>{recoveryFields.map(([label,help],i) => {
      const field = id + "-" + i;
      const update = (value: string) => setMinutes(previous => previous.map((n,j) => i === j ? value : n));
      const invalid = !!minutes[i] && !/^\d{1,7}$/.test(minutes[i]);
      return <div className={s.recovery} key={label}>
        <label htmlFor={field}>{label}</label>
        {i < 2 && <select className="text-input" id={field} aria-describedby={field+"-help"}
          value={custom[i] ? "custom" : minutes[i]} onChange={event => {
            const next = event.target.value;
            setCustom(previous => previous.map((flag,j) => i === j ? next === "custom" : flag));
            update(next === "custom" ? "" : next);
          }}>
          <option value="">Choose target</option>
          {targets.map(n => <option key={n} value={n}>{n < 60 ? n + " minutes" : n === 60 ? "1 hour" : n/60 + " hours"}</option>)}
          <option value="custom">Custom minutes…</option>
        </select>}
        {(i >= 2 || custom[i]) && <input id={i >= 2 ? field : field+"-custom"} aria-label={i >= 2 ? label : "Custom " + label}
          type="number" min="0" max="9999999" step="1" inputMode="numeric" placeholder="Minutes" className="text-input" value={minutes[i]}
          aria-invalid={invalid} aria-describedby={field+"-help"} onChange={event => update(event.target.value)}/>}
        <small id={field+"-help"}>{invalid ? "Enter whole minutes from 0 to 9,999,999." : help}</small>
      </div>;
    })}</div>
    <div aria-live="polite" data-drill-result={result?.passed ? "pass" : result ? "fail" : "pending"}>
      {result ? <><b>{result.passed ? "Both targets met." : "Recovery target missed."}</b> Downtime {describe(result.downtime)} · Data loss {describe(result.dataLoss)}</> :
        "Complete all four fields with nonnegative whole minutes to compare the results."}
    </div>
    <button type="button" className={s.reset} onClick={()=>{ setMinutes(["","","",""]); setCustom([false,false]); }}>Clear drill</button>
  </div>;
}

type Props = { book:Runbook; review: {security:string; storage:string; ha:string; dr:string}; owner:string; center:string; environment:string };
export function OperatingGuide({book, review, owner, center, environment}:Props) {
  return <div className={s.guide}>
    <section id="security">
      <h2>Security boundary</h2>
      <p>{review.security}</p>
      <Checklist items={book.security} proof="Verify" />
      <h3>Storage and data protection</h3>
      <p>{review.storage}</p><p>{book.data}</p>
    </section>
    <section id="audit">
      <h2>Auditing and incident investigation</h2>
      <p>Collect evidence from each layer. Trigger a controlled test, record its UTC time and request ID, then verify that the expected records arrive.</p>
      <Checklist items={book.audit} proof="Investigate" />
      <AuditQueries />
    </section>
    <section id="governance">
      <h2>Governance and ownership</h2>
      <p>Apply the suggested tags to eligible resources. Confirm each assignment and review date with the accountable team.</p>
      <dl className={s.tags}>{[["Owner",owner],["Environment",environment],["Cost center",center]].map(([tag,value])=>
        <div key={tag}><dt>{tag}</dt><dd>{value}</dd></div>)}</dl>
      <Checklist items={book.governance} proof="Review and evidence" />
      <p>Use Azure Policy in audit mode first. Review exemptions with an owner and expiry date before enforcing controls. Set budget alerts against actual spend and reconcile shared charges once.</p>
    </section>
    <section id="recovery">
      <h2>High availability</h2>
      <p>{review.ha}</p>
      <div className={s.drill}>{["Failure to simulate","Controlled exercise","Pass condition"].map((title,i) =>
        <div key={title}><h3>{title}</h3><p>{book.availability[i]}</p></div>)}</div>
      <h2>Disaster recovery</h2>
      <p>{review.dr}</p>
      <ol className={s.steps}>{["Prepare","Restore","Validate","Fail back"].map((label,i) =>
        <li key={label}><strong>{label}</strong><span>{book.recovery[i]}</span></li>)}</ol>
      <RecoveryTest />
      <p><b>Additional costs</b> · {book.extra}</p>
      <nav className={s.quick} aria-label="Recovery guidance">
        <a href="#scenario">Compare the cost of a change ↑</a>
        <a href="https://learn.microsoft.com/en-us/azure/well-architected/reliability/disaster-recovery">Microsoft recovery guidance ↗</a>
        <a href="https://learn.microsoft.com/en-us/azure/storage/common/storage-redundancy">Storage redundancy ↗</a>
      </nav>
    </section>
  </div>;
}
