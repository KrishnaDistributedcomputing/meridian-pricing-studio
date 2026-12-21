import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArchitectureCatalog } from "@/components/architecture-catalog";
import { SampleFlow } from "@/components/sample-flow";
import { ARCHITECTURES, architectureTotal, type DemoModel } from "@/lib/demo/architectures";
import { formatMoney } from "@/lib/format";
import { Topology } from "@/components/calculator/topology";
import { sampleEdges, sampleNodes } from "@/lib/calculator/blueprint";
import { HubExplorer } from "@/components/calculator/hub-explorer";
import { hubCharges, exampleCosts, type HubId } from "@/lib/calculator/hub";
import { GuidedDemo } from "@/components/calculator/guided-demo";
import { OutcomeStudio } from "@/components/calculator/outcome-studio";
import { CURRENCIES } from "@/lib/pricing/types";
import { estimate, type Estimate } from "./model";
import { readBudget, type BudgetFile } from "./budget";
import { readSheets, WorkbookError } from "./read-xlsx";
import "./screen.css";

const exampleTotal = hubCharges(exampleCosts).subtotal;
const designs = [
  { id: "catalog", name: "Architecture library" },
  { id: "hub", name: "Hub and spoke · 3D" },
  { id: "topology", name: "Web application · 3D" },
  { id: "web", name: "Web + PostgreSQL" },
  { id: "aks", name: "AKS" },
  { id: "ai", name: "AI / RAG" },
  { id: "data", name: "Analytics" },
];

function App() {
  const [design, selectDesign] = useState("catalog");
  const [model, selectModel] = useState<DemoModel>("payg");
  const sample = ARCHITECTURES.find(item => item.id === design);
  const [demo, setDemo] = useState(false);
  function toggleDemo(visible: boolean) {
    setDemo(visible);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  }
  const input = useRef<HTMLInputElement>(null);
  const review = useRef<HTMLDialogElement>(null);
  const [incoming, setIncoming] = useState<BudgetFile>();
  const [plan, setPlan] = useState<BudgetFile>();
  const [pending, prepare] = useState<Estimate>();
  const [currency, choose] = useState("");
  const [opened, show] = useState<Estimate>();
  const [error, warn] = useState("");
  const [busy, reading] = useState(false);
  const [version, refresh] = useState(0);
  async function open(file: File) {
    warn(""); reading(true);
    try {
      const grids = await readSheets(file);
      const budget = readBudget(grids, file.name);
      if (budget) {
        setIncoming(budget);
        review.current?.showModal();
        return;
      }
      const loaded = await estimate(file, grids);
      prepare(loaded);
      choose(loaded.currency);
      review.current?.showModal();
    } catch (e) {
      warn(e instanceof WorkbookError ? e.message : "Couldn’t read the workbook. Open a fresh Azure Pricing Calculator .xlsx export in a current browser.");
    } finally { reading(false) }
  }
  function display(next?: Estimate, budget?: BudgetFile) {
    setPlan(budget);
    setIncoming(undefined);
    show(next);
    if (budget || plan) selectDesign("catalog");
    else if (design !== "catalog") selectDesign("hub");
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
          {(design === "hub" || !!opened) && <span className="state" aria-live="polite">
            {opened ? <><b>{opened.currency} · PAYG</b> · {opened.lines.length} {opened.lines.length === 1 ? "line" : "lines"}</> : <>Illustrative costs · CAD</>}
          </span>}
          {plan && <span className="state">Budget · {plan.overrides} overrides</span>}
          {(opened || plan) && <button className="quiet" disabled={busy} onClick={() => display()}>Back to sample</button>}
          <input ref={input} type="file" accept=".xlsx" hidden aria-label="Azure PAYG or Meridian budget workbook" onChange={e => {
            const file = e.currentTarget.files?.[0]; e.currentTarget.value = "";
            if (file) void open(file);
          }} />
          <button className="open" disabled={busy} onClick={() => input.current?.click()}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 12V5h6l2 3h8v4M4 12h18l-3 7H2z" />
            </svg>
            {busy ? "Reading locally…" : (opened || plan) ? "Change workbook" : "Open workbook"}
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
        {error && <div role="alert" className="warn"><span><strong>Workbook not applied. </strong>{error} {(opened || plan) ? "Your previous workbook is still active." : "Sample mode is still active."}</span><button className="quiet" onClick={() => warn("")}>Dismiss</button></div>}
        <nav className="designs" aria-label="Reference designs">
          {designs.filter(item => !opened || item.id === "catalog" || item.id === "hub").map(item => <button key={item.id} type="button" aria-pressed={item.id === design}
            onClick={() => selectDesign(item.id)}>{item.name}</button>)}
        </nav>
        <div hidden={design !== "catalog"}>
          <ArchitectureCatalog key={version} workbook={opened} plan={plan} initialId={plan?.selected} />
        </div>
        {design === "topology" && <Topology nodes={sampleNodes} edges={sampleEdges} currency="" />}
        {sample && <section className="workload">
          <div className="summary">
            <div><p>{sample.region}</p><h2>{sample.title}</h2></div>
            <div className="budget"><p>Illustrative USD / month</p><b>{formatMoney(architectureTotal(sample.lines, model), "USD")}</b></div>
          </div>
          <p>{sample.summary}</p>
          <SampleFlow architecture={sample} model={model} />
          <div className="plans" role="group" aria-label="Sample purchasing model">
            {(["payg", "year-1", "ri-3"] as const).map(option => (
              <button key={option} type="button" aria-pressed={option === model} onClick={() => selectModel(option)}>
                {option === "payg" ? "Pay as you go" : option === "year-1" ? "1-year RI" : "3-year RI"}
                <b>{formatMoney(architectureTotal(sample.lines, option), "USD")}</b>
              </button>))}
          </div>
        </section>}
        {design === "hub" && <>
        <HubExplorer key={version} lines={opened?.lines} currency={opened?.currency || "CAD"} priceSource={opened ? source : undefined} onAssign={assign} options={<button type="button" className="quiet" disabled={busy} onClick={() => toggleDemo(true)}>Guided demo →</button>} />
        <details className="outcomes">
          <summary>
            <strong>Model business outcomes</strong>
            <span>{opened ? "Uses the full PAYG estimate, including unassigned charges" : "Uses illustrative monthly costs for the entire network"}</span>
          </summary>
          <OutcomeStudio key={version} monthly={monthly} currency={opened?.currency || "CAD"} source={source} />
        </details>
        </>}
      </div>
    </main>
    <footer className="frame privacy">
      <span>Open the Meridian budget workbook or an Azure PAYG export (.xlsx, up to 15 MB). The 3D hub has separate assignments.</span>
      <span>Files stay in this tab. Export your changes before reloading or switching workbooks.</span>
    </footer>
    <dialog className="review" ref={review} aria-labelledby="review-title" onClose={() => { prepare(undefined); choose("") }}>
      <h2 id="review-title">{incoming ? "Open architecture budgets" : "Confirm pay-as-you-go costs"}</h2>
      {incoming && <>
        <p className="file">{incoming.name}</p>
        <div className="amount"><span>{Object.keys(incoming.data).length} designs</span><strong>{incoming.overrides} monthly overrides</strong></div>
        <p>Load USD amounts from Costs and tags from Guidance. Blank overrides use the sample amount. This replaces current edits and assignments in this tab.</p>
        <div className="actions">
          <button className="quiet" onClick={() => review.current?.close()}>Cancel</button>
          <button className="open" onClick={() => display(undefined, incoming)}>Load budgets</button>
        </div>
      </>}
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
        <p>These monthly charges will replace {opened ? "your current workbook and assignments" : "the sample costs"}. This clears current budget edits and assignments. Match each charge to a design component or use the independent 3D hub view.</p>
        <div className="actions">
          <button className="quiet" onClick={() => review.current?.close()}>Cancel</button>
          <button className="open" disabled={!currency} onClick={() => display({ ...pending, currency })}>Confirm PAYG</button>
        </div>
      </>}
    </dialog>
  </>;
}
createRoot(document.getElementById("app")!).render(<App />);
