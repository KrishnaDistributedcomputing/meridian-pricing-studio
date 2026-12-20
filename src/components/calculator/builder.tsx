"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { calculatorLine, newDraft, SERVICES, type Draft, type Service } from "@/lib/calculator-builder";
import { CURRENCIES } from "@/lib/pricing/types";
import { Field } from "../ui";
import { Configuration, Regions } from "./configuration";
import { Icon, ServiceIcon } from "./icons";
import styles from "./builder.module.css";

type Selection = { initial: Draft; index?: number };

function Picker({ onPick }: { onPick: (service: Service) => void }) {
  const [term, setTerm] = useState("");
  const matches = SERVICES.filter((item) =>
    `${item.name} ${item.id} ${item.description}`.toLowerCase().includes(term.trim().toLowerCase()),
  );
  return (
    <>
      <div className={styles.pickerHead}>
        <h2>Choose a service</h2>
        <label className={styles.filter}>
          <Icon name="search" />
          <input type="search" className="text-input" aria-label="Filter services" placeholder="Filter services" value={term} onChange={(e) => setTerm(e.target.value)} />
        </label>
      </div>
      <div className={styles.grid}>
        {matches.map((service) => (
          <button key={service.id} className={styles.tile} onClick={() => onPick(service)}>
            <ServiceIcon id={service.id} />
            <span><strong>{service.name}</strong><small>{service.description}</small></span>
            <Icon name="plus" />
          </button>
        ))}
      </div>
      {!matches.length && <div className={styles.lookup}>
        <p>No guided form matches that search. Look up the service in the Azure retail catalog.</p>
        <button type="button" className="btn" onClick={() => onPick(SERVICES.find((s) => s.id === "catalog")!)}>Other Azure service</button>
      </div>}
    </>
  );
}

function Review({ drafts, onEdit, busy }: { drafts: Draft[]; onEdit: (index: number) => void; busy: boolean }) {
  return (
    <div className={styles.review}>
      <h2>Review configuration</h2>
      <p>Verify SKUs, region availability and licensing in Azure Pricing Calculator. Service options here do not confirm quota or pricing eligibility.</p>
      {drafts.map((draft, index) => {
        const line = calculatorLine(draft);
        return (
          <article key={index} className={styles.details}>
            <div className={styles.heading}>
              <ServiceIcon id={draft.service.id} />
              <div><h3>{index + 1}. {line.role}</h3><p>{line.service} · {line.sku}</p></div>
              <button className="btn" disabled={busy} onClick={() => onEdit(index)} aria-label={`Edit line ${index + 1}`}>Edit</button>
            </div>
            <dl>
              <div><dt>Region</dt><dd>{line.region}</dd></div>
              <div><dt>Quantity</dt><dd>{line.quantity}</dd></div>
              {line.settings.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
              {line.notes && <div className={styles.full}><dt>Notes</dt><dd>{line.notes}</dd></div>}
            </dl>
          </article>
        );
      })}
    </div>
  );
}

export function CalculatorBuilder() {
  const [name, setName] = useState("Azure estimate");
  const [region, setRegion] = useState("canadacentral");
  const [currency, setCurrency] = useState("USD");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [downloaded, setDownloaded] = useState(false);
  const [removed, setRemoved] = useState<{ draft: Draft; index: number } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const summary = useRef<HTMLElement>(null);
  const lines = drafts.map(calculatorLine);
  const count = lines.length;
  const stage = selection ? 1 : review ? 2 : 0;
  const warnOnLeave = !downloaded && (count > 0 || !!selection);
  useEffect(() => {
    if (!warnOnLeave) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [warnOnLeave]);

  function focusPanel() {
    requestAnimationFrame(() => {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "start" });
    });
  }
  function select(initial: Draft, index?: number) {
    setSelection({ initial, index });
    setError("");
    setRemoved(null);
    setDownloaded(false);
    focusPanel();
  }
  function changeLines(next: Draft[]) {
    setDrafts(next);
    setDownloaded(false);
    setError("");
    setRemoved(null);
    if (!next.length) setReview(false);
  }
  function save(draft: Draft) {
    const index = selection?.index;
    changeLines(index === undefined ? [...drafts, draft] : drafts.map((item, i) => i === index ? draft : item));
    setSelection(null);
    focusPanel();
  }
  function showReview(show: boolean) {
    setReview(show);
    setRemoved(null);
    setError("");
    focusPanel();
  }
  async function download() {
    if (!count || !name.trim() || selection || busy) return;
    setBusy(true);
    setError("");
    try {
      const { buildCalculatorWorkbook } = await import("@/lib/calculator-workbook");
      const bytes = await buildCalculatorWorkbook({ name: name.trim(), currency, lines });
      const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.download = `${name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 80)}-${currency}.xlsx`;
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      setDownloaded(true);
    } catch {
      setError("Excel export failed. Your selections are still here. Try downloading again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`page ${styles.builder}`}>
      <div className={styles.top}>
        <Link href="/studio" onNavigate={(event) => {
          if (warnOnLeave && !window.confirm("Leave this draft? Any changes since the last download will be lost.")) event.preventDefault();
        }}><Icon name="back" size={15} /> New estimate</Link>
        <ol className={styles.steps} aria-label="Estimate steps">
          {["Services", "Configure", "Review & export"].map((label, i) => (
            <li key={label} aria-current={i === stage ? "step" : undefined} data-past={i < stage}>
              <span>{i < stage ? <Icon name="check" size={14} /> : i + 1}</span>{label}
            </li>
          ))}
        </ol>
      </div>
      <h1>Azure configuration builder</h1>
      <p className={styles.description}>Choose services and export the settings you’ll enter in Azure Pricing Calculator.</p>
      <fieldset className={styles.meta} disabled={busy}>
        <legend className="sr-only">Estimate details</legend>
        <Field label="Estimate name">
          <input className="text-input" maxLength={90} required value={name} onChange={(e) => { setName(e.target.value); setDownloaded(false); }} />
        </Field>
        <Field label="Default region for new lines">
          <select className="text-input" value={region} disabled={!!selection} onChange={(e) => setRegion(e.target.value)}><Regions /></select>
        </Field>
        <Field label="Workbook currency">
          <select className="text-input" value={currency} onChange={(e) => { setCurrency(e.target.value); setDownloaded(false); }}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
        </Field>
      </fieldset>
      <div className={styles.layout}>
        <section tabIndex={-1} ref={panel} className={styles.panel} aria-label="Service configuration">
          {count > 0 && !selection && (
            <div className={styles.shortcut}>
              <span>{count} {count === 1 ? "line" : "lines"} · {currency}</span>
              {review ? (
                <button className="btn" onClick={() => {
                  summary.current?.focus({ preventScroll: true });
                  summary.current?.scrollIntoView({ block: "start" });
                }}>Go to Excel export <Icon name="arrow" /></button>
              ) : (
                <button className="btn primary" disabled={!name.trim()} onClick={() => showReview(true)}>Review estimate <Icon name="arrow" /></button>
              )}
            </div>
          )}
          {selection ? <Configuration initial={selection.initial} editing={selection.index !== undefined} onSave={save}
            onCancel={() => { setSelection(null); focusPanel(); }} /> :
            review ? <Review drafts={drafts} busy={busy} onEdit={(index) => select(drafts[index], index)} /> :
            <Picker onPick={(service) => select(newDraft(service, region))} />}
        </section>
        <aside ref={summary} tabIndex={-1} className={styles.rail} aria-label="Estimate summary">
          <div className={styles.railTitle}>
            <h2>{stage === 2 ? "Excel workbook" : "Your estimate"}</h2>
            <span aria-live="polite">{count} {count === 1 ? "line" : "lines"}</span>
          </div>
          {stage === 2 ? (
            <div className={styles.guide}>
              <div className={styles.file}><Icon name="sheet" size={26} /><strong>{name.trim() || "Estimate"} · {currency}</strong></div>
              <p><b>Configuration</b> lists the SKU, region, quantity and settings for each service.</p>
              <p><b>Costing</b> has blue cells for monthly and upfront amounts. Enter a confirmed zero where applicable to complete the totals.</p>
              <p>Enter settings manually in the <a href="https://azure.microsoft.com/en-us/pricing/calculator/" target="_blank" rel="noreferrer">Azure Pricing Calculator</a>. This workbook is a planning aid.</p>
            </div>
          ) : !count ? (
            <div className={styles.empty}>
              <Icon name="sheet" size={32} />
              <strong>Start with a service</strong>
              <p>Configured lines will appear here for review.</p>
            </div>
          ) : (
            <ol className={styles.cart}>
              {lines.map((line, index) => (
                <li key={index}>
                  <ServiceIcon id={drafts[index].service.id} />
                  <div>
                    <strong>{line.role}</strong>
                    <span>{line.quantity} × {line.sku}</span>
                    <span>{line.region}</span>
                    {!selection && <div className={styles.actions}>
                      <button aria-label={`Edit line ${index + 1}`} onClick={() => select(drafts[index], index)}>Edit</button>
                      <button aria-label={`Duplicate line ${index + 1}`} onClick={() => changeLines([...drafts, { ...drafts[index], role: `${line.role.slice(0, 93)} (copy)` }])}>Duplicate</button>
                      <button aria-label={`Remove line ${index + 1}`} onClick={() => {
                        changeLines(drafts.filter((_, i) => i !== index));
                        setRemoved({ draft: drafts[index], index });
                      }}>Remove</button>
                    </div>}
                  </div>
                </li>
              ))}
            </ol>
          )}
          {removed && <div className={styles.undo}>Line removed. <button onClick={() => changeLines([...drafts.slice(0, removed.index), removed.draft, ...drafts.slice(removed.index)])}>Undo</button></div>}
          <div className={styles.footer}>
            {!name.trim() && <p className={styles.error} role="alert">Enter an estimate name.</p>}
            {error && <p className={styles.error} role="alert">{error}</p>}
            {stage === 2 ? (
              <>
                <button className="btn primary" disabled={busy || !name.trim()} onClick={() => void download()}>
                  <Icon name="download" />{busy ? "Creating workbook…" : "Download Excel"}
                </button>
                <button className="btn" disabled={busy} onClick={() => showReview(false)}>Back to services</button>
                {downloaded && <p role="status">Download started. After pricing, you can <Link href="/estimates">save Microsoft’s export</Link> in Meridian.</p>}
              </>
            ) : (
              <button className="btn primary" disabled={!count || !!selection || !name.trim()} onClick={() => showReview(true)}>Review &amp; export <Icon name="arrow" /></button>
            )}
            <small>This draft stays in this tab. Download it before leaving.</small>
          </div>
        </aside>
      </div>
    </div>
  );
}
