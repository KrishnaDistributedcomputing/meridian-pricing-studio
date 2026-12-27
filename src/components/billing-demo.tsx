"use client";

import { useState } from "react";
import { billingChange, billingCsv, billingCurrencies, billingEstimate, type BillingEstimate } from "@/lib/estimates/billing-estimate";
import { demoFileLimit, readBillingWorkbook } from "@/lib/estimates/demo-import";
import type { ParsedEstimate } from "@/lib/estimates/parser-core";
import { Icon } from "./calculator/icons";
import s from "./billing-demo.module.css";

const calculator = "https://azure.microsoft.com/pricing/calculator/";

function amount(value: string, currency: string) {
  const [whole, frac = ""] = value.replace(/^-/, "").split(".");
  const decimals = frac.replace(/0+$/, "").padEnd(currency === "JPY" ? 0 : 2, "0");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return currency + " " + (value.startsWith("-") ? "−" : "") + grouped + (decimals ? "." + decimals : "");
}

function Charges({estimate}: {estimate: BillingEstimate}) {
  const {currency, lines} = estimate;
  return <>
    <p>{estimate.createdUtc && <>Pricing date · {estimate.createdUtc} · </>}{estimate.agreement || "Agreement unspecified"} · {estimate.currencyConfirmed ? "Currency confirmed by you" : "Currency from workbook"}</p>
    <ul className={s.charges} aria-label="Calculator charges">
      {lines.map(line => <li key={line.lineOrder}>
        <div><b>{line.service}</b>{line.region && <> · {line.region}</>}<small>{line.label}</small></div>
        <div>{amount(line.monthlyCost!, currency)} / month
          {Number(line.upfrontCost) > 0 && <small>{amount(line.upfrontCost!, currency)} upfront</small>}
        </div>
      </li>)}
    </ul>
  </>;
}

function Totals({estimate, label}: {estimate: BillingEstimate; label: string}) {
  return <section className={s.totals} aria-label={label}>
    <h2>{label}</h2>
    <div>Monthly<strong>{amount(estimate.monthlyTotal, estimate.currency)}</strong></div>
    <div>Upfront<strong>{amount(estimate.upfrontTotal, estimate.currency)}</strong></div>
  </section>;
}

function download(estimate: BillingEstimate) {
  const href = URL.createObjectURL(new Blob(["\ufeff", billingCsv(estimate)], {type:"text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = href;
  link.download = "Azure-Calculator-estimate.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}

export function BillingDemo({onTour}: {onTour: () => void}) {
  const [active, setActive] = useState<BillingEstimate>();
  const [candidate, setCandidate] = useState<ParsedEstimate>();
  const [currency, setCurrency] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function discard() {
    setCandidate(undefined);
    setCurrency("");
    setError("");
  }

  async function read(file: File) {
    discard();
    setBusy(true);
    try {
      if (!/\.xlsx$/i.test(file.name) || !file.size || file.size > demoFileLimit)
        throw Error("Choose an Excel export (.xlsx) up to 2 MB.");
      const quote = await readBillingWorkbook(await file.arrayBuffer());
      if (quote.currency && !billingCurrencies(quote).some(code => code === quote.currency))
        throw Error("Choose a supported currency in Azure Pricing Calculator and export again.");
      setCandidate(quote);
    } catch (reason) {
      setError(reason instanceof Error && reason.constructor === Error && reason.message !== "workbook"
        ? reason.message : "Unable to read this workbook. Export a fresh Excel file and try again.");
    } finally {
      setBusy(false);
    }
  }

  const next = candidate && (candidate.currency || currency) ? billingEstimate(candidate, currency) : undefined;
  const change = active && next ? billingChange(active, next) : null;
  return <main className={s.page}>
    <div className={s.eyebrow}>Meridian demo · Billing estimate</div>
    <h1>Azure Pricing Calculator</h1>
    <p>Preview a workbook or compare two exports in this tab. Meridian keeps the currency and charges from each export. Actual charges appear on your Azure invoice.</p>
    <aside className={s.example}>
      <div><h2>Save an estimate to your account</h2>
        <p>Sign in, choose <b>Upload calculator export</b> and select your Excel file. Review the totals before saving. The preview stays in this tab.</p>
      </div>
      <a className="btn" href="/estimates" target="_blank" rel="noopener noreferrer">Open Calculator estimates ↗</a>
    </aside>
    <section className={s.panel} aria-label="Billing source">
      {active && <div aria-live="polite">
        <Totals label="Current estimate" estimate={active}/>
        <details><summary>Review current charges</summary><Charges estimate={active}/></details>
        <div className={s.actions}>
          <button className="btn primary" type="button" onClick={()=>download(active)}><Icon name="download"/> Download billing CSV</button>
          <button className="btn" type="button" disabled={busy} onClick={()=>{discard();setActive(undefined);}}>Remove estimate</button>
        </div>
      </div>}
      <h2>{active ? "Compare a newer export" : "Start with your Azure estimate"}</h2>
      <p>Choose the services, regions and currency in Microsoft’s calculator. For agreement pricing, sign in and select your billing account. Choose <b>Export</b> and bring the Excel file here.</p>
      <div className={s.actions}>
        <a className="btn" href={calculator} target="_blank" rel="noopener noreferrer">Open Azure Pricing Calculator ↗</a>
        <label className={s.file}>
          <input type="file" aria-label="Azure Pricing Calculator workbook" accept=".xlsx" disabled={busy}
            onChange={e=>{const file=e.target.files?.[0]; e.target.value=""; if (file) void read(file);}}/>
          {active ? "Compare new export" : "Choose Excel export"}
        </label>
      </div>
      <small>One itemized .xlsx file, up to 2 MB. The workbook stays in this tab. Nothing is saved to your account or included in links.</small>
      {busy && <p role="status">Checking workbook charges…</p>}
      {error && <p role="alert" className="warn">{error}{active && " Your current estimate is unchanged."}</p>}
      {candidate && <>
        {!candidate.currency && <label className={s.currency}>Confirm the currency in Azure Pricing Calculator
          <select className="text-input" value={currency} onChange={e=>setCurrency(e.target.value)}>
            <option value="">Choose currency</option>
            {billingCurrencies(candidate).map(code=><option key={code} value={code}>{code}</option>)}
          </select>
          <small>The workbook has no unambiguous currency code. This selection labels the amounts without converting them.</small>
        </label>}
        {next && <>
          <Totals label={active ? "Proposed estimate" : "Workbook preview"} estimate={next}/>
          {active && (change
            ? <p role="status">Change from current · Monthly {amount(change.monthly, next.currency)} · Upfront {amount(change.upfront, next.currency)}</p>
            : <p role="alert">The currencies differ. Compare exports in the same currency or remove the current estimate first.</p>)}
          <Charges estimate={next}/>
          <small>Monthly and upfront charges reconcile with the exported totals. Support is counted once. No retail rates or sample charges are added.</small>
        </>}
        <div className={s.actions}>
          <button type="button" className="btn primary" disabled={!next || (!!active && !change)}
            onClick={()=>{if (next) {setActive(next);discard();}}}>{active ? "Apply new estimate" : "Use Calculator estimate"}</button>
          <button type="button" className="btn" onClick={discard}>Discard preview</button>
        </div>
      </>}
    </section>
    {!active && !candidate && !busy && <aside className={s.example}>
      <div><h2>Build a quote step by step</h2><p>Choose an architecture, set its region and usage, then see what changes the bill.</p></div>
      <a href="#costing" className="btn primary">Try the costing demo <Icon name="arrow"/></a>
    </aside>}
    {!active && !candidate && <aside className={s.example}>
      <div><h2>Explore a retail example</h2><p>Try the 10-step support centre walkthrough with Microsoft retail prices and sample assumptions.</p></div>
      <button className="btn" type="button" disabled={busy} onClick={onTour}>Try retail example <Icon name="arrow"/></button>
    </aside>}
  </main>;
}
