import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { HubExplorer } from "@/components/calculator/hub-explorer";
import { hubCharges, exampleCosts, type HubId } from "@/lib/calculator/hub";
import { GuidedDemo } from "@/components/calculator/guided-demo";
import { OutcomeStudio } from "@/components/calculator/outcome-studio";
import { CURRENCIES } from "@/lib/pricing/types";
import { estimate, type Estimate } from "./model";
import { WorkbookError } from "./read-xlsx";
import "./screen.css";

const exampleTotal = hubCharges(exampleCosts).subtotal;
function App() {
  const [demo, setDemo] = useState(false);
  function toggleDemo(visible: boolean) {
    setDemo(visible);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  }
  const input = useRef<HTMLInputElement>(null);
  const review = useRef<HTMLDialogElement>(null);
  const [pending, prepare] = useState<Estimate>();
  const [currency, choose] = useState("");
  const [opened, show] = useState<Estimate>();
  const [error, warn] = useState("");
  const [busy, reading] = useState(false);
  const [version, refresh] = useState(0);
  async function open(file: File) {
    warn(""); reading(true);
    try {
      const loaded = await estimate(file);
      prepare(loaded);
      choose(loaded.currency);
      review.current?.showModal();
    } catch (e) {
      warn(e instanceof WorkbookError ? e.message : "Couldn’t read the workbook. Open a fresh Azure Pricing Calculator .xlsx export in a current browser.");
    } finally { reading(false) }
  }
  function display(next?: Estimate) {
    show(next);
    warn("");
    prepare(undefined);
    choose("");
    refresh(v => v + 1);
    review.current?.close();
  }
  function assign(id: string, target?: HubId) {
    show(prev => prev && { ...prev, lines: prev.lines.map(x => x.id === id ? { ...x, target } : x) });
  }
  const monthly = opened ? (opened.lines.every(x => x.monthly != null) ? opened.total : null) : exampleTotal;
  const source = opened ? opened.name + " · PAYG" : "Illustrative hub costs";
  return <>
    <header className="mast">
      <div className="frame mastInner">
        <div className="wordmark">
          <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#0078d4" />
            <path d="M8 21.5c3.2-6.4 6.2-9.6 8-9.6s4.8 3.2 8 9.6" stroke="white" strokeWidth="2" fill="none" strokeLinecap="round" />
            <circle cx="16" cy="11.2" r="2.3" fill="white" />
          </svg>
          <strong>Meridian</strong>
          <span className="context">Azure cost modeling</span>
        </div>
        {demo ? <span className="state">Guided demo · Fictional CAD costs</span> : <div className="bar">
          <span className="state" aria-live="polite">
            {opened ? <><b>{opened.currency} · PAYG</b> · {opened.lines.length} {opened.lines.length === 1 ? "line" : "lines"}</> : <>Illustrative costs · CAD</>}
          </span>
          {opened && <button className="quiet" disabled={busy} onClick={() => display()}>Back to sample</button>}
          <input ref={input} type="file" accept=".xlsx" hidden aria-label="Azure PAYG workbook" onChange={e => {
            const file = e.currentTarget.files?.[0]; e.currentTarget.value = "";
            if (file) void open(file);
          }} />
          <button className="open" disabled={busy} onClick={() => input.current?.click()}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 12V5h6l2 3h8v4M4 12h18l-3 7H2z" />
            </svg>
            {busy ? "Reading locally…" : opened ? "Change workbook" : "Open PAYG workbook"}
          </button>
        </div>}
      </div>
    </header>
    <main className="frame">
      {demo && <>
        <p className="demoNote">This offline demo uses sample data. Real change requests require signing in to Meridian Pricing Studio.</p>
        <GuidedDemo close={() => toggleDemo(false)} />
        <p className="demoNote">For a real change request, open the signed-in studio. This file keeps practice decisions in memory only.</p>
      </>}
      <div hidden={demo}>
        {error && <div role="alert" className="warn"><span><strong>Workbook not applied. </strong>{error} {opened ? "Your previous workbook is still active." : "Sample mode is still active."}</span><button className="quiet" onClick={() => warn("")}>Dismiss</button></div>}
        <HubExplorer key={version} lines={opened?.lines} currency={opened?.currency || "CAD"} priceSource={opened ? source : undefined} onAssign={assign} options={<button type="button" className="quiet" disabled={busy} onClick={() => toggleDemo(true)}>Guided demo →</button>} />
        <details className="outcomes">
          <summary>
            <strong>Model business outcomes</strong>
            <span>{opened ? "Uses the full PAYG estimate, including unassigned charges" : "Uses illustrative monthly costs for the entire network"}</span>
          </summary>
          <OutcomeStudio key={version} monthly={monthly} currency={opened?.currency || "CAD"} source={source} />
        </details>
      </div>
    </main>
    <footer className="frame privacy">
      <span>Offline preview · Azure Pricing Calculator PAYG export (.xlsx, up to 15 MB)</span>
      <span>Files stay in this tab. Reload to clear the workbook and assignments.</span>
    </footer>
    <dialog className="review" ref={review} aria-labelledby="review-title" onClose={() => { prepare(undefined); choose("") }}>
      <h2 id="review-title">Confirm pay-as-you-go costs</h2>
      {pending && <>
        <p className="file">{pending.name}</p>
        <div className="amount">
          <span>{pending.lines.length} {pending.lines.length === 1 ? "service line" : "service lines"}</span>
          <strong>{currency ? new Intl.NumberFormat("en-CA", { style: "currency", currency, currencyDisplay: "code" }).format(pending.total) : pending.total.toLocaleString("en-CA", { maximumFractionDigits: 4 })} / month</strong>
        </div>
        {!pending.currency && <>
          <label htmlFor="ccy">Which currency did you select in the calculator?</label>
          <select value={currency} id="ccy" onChange={e => choose(e.target.value)}>
            <option value="">Choose currency</option>
            {CURRENCIES.filter(k => !pending.dollar || ["USD", "AUD", "CAD"].includes(k)).map(k => <option key={k}>{k}</option>)}
          </select>
          <p>This sets the currency label without converting amounts.</p>
        </>}
        <p>Use a pay-as-you-go estimate only. Some exports omit reservation and savings plan details.</p>
        <p>These monthly charges will replace {opened ? "your current workbook and assignments" : "the sample costs"}. The reference network stays the same. Match each charge to its service after opening.</p>
        <div className="actions">
          <button className="quiet" onClick={() => review.current?.close()}>Cancel</button>
          <button className="open" disabled={!currency} onClick={() => display({ ...pending, currency })}>Confirm PAYG</button>
        </div>
      </>}
    </dialog>
  </>;
}
createRoot(document.getElementById("app")!).render(<App />);
