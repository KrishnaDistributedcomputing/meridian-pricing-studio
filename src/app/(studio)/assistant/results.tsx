"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { regionLabel } from "@/lib/azure/regions";
import { call, message, type Context, type Draft } from "./workflow";
import css from "./assistant.module.css";

function Notes({ title, items }: { title: string; items: string[] }) {
  return items.length ? <details><summary>{title} · {items.length}</summary>
    <ul>{items.map((text, i) => <li key={i}>{text}</li>)}</ul>
  </details> : null;
}

export function TextSection({ text, title }: { text: string; title: string }) {
  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "Meridian-" + title.replace(/[^A-Za-z0-9-]+/g, "-").slice(0, 80) + ".txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // Keep customer text inert. No Markdown links, HTML or embedded resources.
  return <details><summary>{title}</summary>
    <button className="btn" type="button" onClick={download}>Download text</button>
    <div className={css.text}>{text}</div>
  </details>;
}

function Evidence({ draft, inspect }: { draft: Draft; inspect: (component: string) => void }) {
  const { estimate: e, comparison: c } = draft;
  const { rate, dateTime } = useDisplayFormat();
  const display = (v: string | null | undefined, currency = e.currency) => v == null ? "—" : rate(v, currency, 2);
  return <>
    <div className={css.metrics}>
      <div><small>{e.coverage === "complete" ? "Monthly estimate" : "Monthly subtotal"}</small>
        <strong>{display(e.coverage === "complete" ? e.totals.monthly : e.pricedSubtotal)}</strong></div>
      <div><small>Annual recurring</small><strong>{display(e.totals.annual)}</strong></div>
      <div><small>Upfront</small><strong>{display(e.totals.upfront)}</strong></div>
    </div>
    {e.coverage !== "complete" && <p className={css.alert}>Incomplete estimate. Missing charges are excluded from the subtotal.</p>}
    {e.warnings.map((text, i) => <p className={css.alert} key={i}>{text}</p>)}
    {c && <>
      <h3>Baseline comparison</h3>
      <div className={css.scroll}><table>
        <thead><tr><th>Period</th><th>Baseline</th><th>Draft</th><th>Change</th></tr></thead>
        <tbody>{(["monthly","annual","upfront"] as const).map(key => <tr key={key}>
          <th>{key}</th><td>{display(c.before.totals[key], c.before.currency)}</td><td>{display(c.after.totals[key], c.after.currency)}</td>
          <td>{c.comparable ? display(c.change?.[key]) : "—"}</td>
        </tr>)}</tbody>
      </table></div>
      {!c.comparable && <p className={css.alert}>These estimates use different pricing bases or have missing values. A change cannot be calculated.</p>}
      <Notes title="Comparison notes" items={c.issues} />
      <Notes title="Matched and unmatched lines" items={c.lines.map(line => [line.beforeLineId || "—", "→", line.afterLineId || "—", "·", line.match, c.comparable && line.change?.monthly != null ? display(line.change.monthly) + " / month" : ""].join(" "))} />
    </>}
    <h3>Azure line items</h3>
    {e.lines.map(line => {
      const linked = draft.design?.costMapping.find(mapping => mapping.lineIds.includes(line.lineId));
      return <details key={line.lineId}>
        <summary><span className={css.lineTitle}><span>{line.service} · {line.sku}</span>
          <b>{line.status === "included" || line.status === "allowance" ? "Included" : line.monthly != null ? display(line.monthly) + "/mo" : line.status}</b>
        </span></summary>
        <p>{line.lineId} · {line.meter} · {regionLabel(line.region)} · {line.status}</p>
        <p>{line.quantity} {line.unit} · unit price {line.unitPrice == null ? "—" : rate(line.unitPrice, e.currency, 2)} · upfront {display(line.upfront)}</p>
        <p>{line.formula}</p>
        <p className="muted">{line.source.source.replaceAll("_", " ")} · {line.source.sourceId} · {dateTime(line.source.asOf)}</p>
        {linked && <button type="button" className="btn" onClick={() => inspect(linked.componentId)}>Locate in design</button>}
      </details>;
    })}
    <TextSection title="Cost evidence and Calculator checklist" text={JSON.stringify({currency:e.currency,region:e.region,
      coverage:e.coverage, pricedSubtotal:e.pricedSubtotal, totals:e.totals, lines:e.lines, assumptions:e.assumptions,
      exclusions:e.exclusions,warnings:e.warnings,comparison:c},null,2)} />
    <Notes title="Pricing assumptions" items={e.assumptions} />
    <Notes title="Exclusions" items={e.exclusions} />
    <p>Use these SKUs and quantities to build your customer estimate in the <a href="https://azure.microsoft.com/en-us/pricing/calculator/" target="_blank" rel="noopener noreferrer">Azure Pricing Calculator ↗</a>.
      {" "}<Link href="/estimates">Upload the Excel export</Link> to preserve those prices.</p>
  </>;
}

function Diagram({ design, estimate, selected, onSelect }: {
  design: NonNullable<Draft["design"]>; estimate: Draft["estimate"]; selected: string; onSelect: (id: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const { rate } = useDisplayFormat();
  const components = new Map(design.components.map(c => [c.componentId, c]));
  const mapping = design.costMapping.find(m => m.componentId === selected);
  const linked = estimate.lines.filter(line => mapping?.lineIds.includes(line.lineId));
  const active = components.get(selected);
  const node = (id: string) => <button type="button" aria-pressed={id === selected} onClick={() => onSelect(id)}>
    {components.get(id)?.name || id}<small>{components.get(id)?.boundary}</small>
  </button>;
  return <>
    <div className={css.row}>
      <h3>Traffic and trust boundaries</h3>
      <button className="btn" type="button" aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused ? "Resume flow" : "Pause flow"}</button>
    </div>
    <div className={css.diagram} data-paused={paused}>
      {design.flows.map((flow, i) => <div key={i} className={css.hop}>
        <span>{flow.step}</span>{node(flow.from)}
        <span className={css.route}><span>{flow.protocol}</span><i aria-hidden="true" /><span className={css.sr}>to</span></span>
        {node(flow.to)}<p>{flow.purpose}</p>
      </div>)}
      {!design.flows.length && <p>Flow details need confirmation. Inspect the components below.</p>}
    </div>
    <label>Inspect a component
      <select value={selected} onChange={e => onSelect(e.target.value)}>
        {design.components.map(c => <option value={c.componentId} key={c.componentId}>{c.name}</option>)}
      </select>
    </label>
    {active && <div className={css.note} aria-live="polite">
      <strong>{active.name}</strong> · {active.boundary} · {mapping?.coverage || "unpriced"}
      {linked.map(l => <p key={l.lineId}>{l.lineId} · {l.sku} · {l.monthly == null || l.status === "included" ? l.status : rate(l.monthly, estimate.currency, 2) + " / month"}</p>)}
      {!linked.length && <p>No separate price line. Verify coverage before finalizing.</p>}
    </div>}
    <Notes title="Open design questions" items={design.openQuestions} />
  </>;
}

function Runbook({ draft }: { draft: Draft }) {
  const { plan, readiness } = draft;
  if (!plan) return null;
  return <>
    <p className={readiness?.status === "ready_for_review" ? css.note : css.alert}>
      <strong>{readiness?.status.replaceAll("_", " ") || "Readiness not checked"}</strong> · This is a planning checklist. No Azure changes have been made.
    </p>
    {plan.blockers.map((b, i) => <p key={i} className={css.alert}>{b}</p>)}
    <h3>Readiness checks</h3>
    {readiness?.checks.map(check => <details key={check.checkId}>
      <summary>{check.status} · {check.finding}</summary>
      <p>{check.remediation || "Keep the supporting evidence with the change record."}</p>
    </details>)}
    <h3>Implementation sequence</h3>
    {plan.steps.map(step => <details key={step.stepId}>
      <summary>{step.stepId} · {step.phase} · {step.ownerRole}</summary>
      <p>{step.task}</p>
      <p><b>Depends on</b> {step.dependsOn.join(", ") || "Start"} · {step.approvalRequired ? "Approval required" : "Follow change policy"}</p>
      <p><b>Prerequisites</b> {step.prerequisites.join(" · ")}</p>
      <p><b>Verify</b> {step.acceptance}</p><p><b>Rollback</b> {step.rollback}</p>
      <small>{[...step.componentIds, ...step.lineIds].join(" · ")}</small>
    </details>)}
    {draft.runbook && <TextSection title="Full deployment plan" text={draft.runbook} />}
  </>;
}

export function Results({ draft, edit, context }: { draft: Draft; edit?: () => void; context?: Context }) {
  const [tab, setTab] = useState("Estimate");
  const [component, setComponent] = useState(draft.design?.components[0]?.componentId || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (context) heading.current?.focus(); }, [context]);
  async function prepare() {
    if (!context) return;
    setBusy(true);
    setError("");
    try {
      const result = await call<{ reviewId: string }>("review_prepare", {
        ...context, artifactRefs: draft.artifactRefs, recordId: draft.estimate.recordId, expectedVersion: 0,
      });
      setReview(result.reviewId);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  return <section className={"card " + css.card}>
    <div className={css.row}>
      <h2 ref={heading} tabIndex={-1}>Draft · {regionLabel(draft.estimate.region)} · {draft.estimate.currency}</h2>
      {edit && <button className="btn" type="button" onClick={edit} disabled={busy}>Edit assumptions</button>}
    </div>
    <div className={css.actions}>
      {["Estimate", ...(draft.design ? ["Design"] : []), ...(draft.plan ? ["Deployment plan"] : [])].map(t =>
        <button key={t} className={tab === t ? "btn primary" : "btn"} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}
    </div>
    {tab === "Estimate" && <Evidence draft={draft} inspect={id => { setComponent(id); setTab("Design"); heading.current?.focus(); }} />}
    {tab === "Design" && draft.design && <>
      <Diagram design={draft.design} estimate={draft.estimate} selected={component} onSelect={setComponent} />
      {draft.narrative && <TextSection text={draft.narrative} title="Written architecture" />}
    </>}
    {tab === "Deployment plan" && <Runbook draft={draft} />}
    {context && <div className={css.actions}>
      {review ? <Link href={"/reviews/" + encodeURIComponent(review)} className="btn primary">Open private review →</Link>
        : <button className="btn primary" disabled={busy} type="button" onClick={prepare}>{busy ? "Preparing review…" : "Prepare private review"}</button>}
      <span role="status">{review ? "Review created. Open it to approve or reject the draft." : "Approval is required to save this package."}</span>
    </div>}
    {error && <p role="alert" className={css.alert}>{error}</p>}
  </section>;
}
