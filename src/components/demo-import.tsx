"use client";

import { useEffect, useState } from "react";
import type { ParsedEstimate } from "@/lib/estimates/parser-core";
import { checkDemoWorkbook, demoFileLimit, readDemoWorkbook } from "@/lib/estimates/demo-import";
import s from "./demo-import.module.css";

function amount(value: string | number | null, currency: string | null) {
  if (value == null) return "Not specified";
  if (Number(value) === 0) return "No charge";
  return (currency ?? "Unknown currency") + " " + Number(value).toLocaleString("en-US", {
    minimumFractionDigits: 2, maximumFractionDigits: Math.abs(Number(value)) < 0.01 ? 8 : 2,
  });
}

export function DemoImport({ monthly, applied, onApply }: {
  monthly: number; applied: boolean; onApply: (monthly: number | null) => void;
}) {
  const [quote, setQuote] = useState<ParsedEstimate>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  // The tour header can remove the active quote from any chapter.
  useEffect(() => {
    if (!applied) { setQuote(undefined); setConfirmed(false); }
  }, [applied]);
  const issue = quote && checkDemoWorkbook(quote);
  const delta = quote ? Math.round(Number(quote.monthlyTotal) * 100) - Math.round(monthly * 100) : 0;
  function clear() {
    if (applied) onApply(null);
    setQuote(undefined);
    setConfirmed(false);
    setError("");
  }
  async function read(file: File) {
    clear();
    if (!/\.xlsx$/i.test(file.name) || !file.size || file.size > demoFileLimit) {
      setError("Choose a nonempty .xlsx export up to 2 MB.");
      return;
    }
    setBusy(true);
    try {
      setQuote(await readDemoWorkbook(await file.arrayBuffer()));
    } catch (reason) {
      setError(reason instanceof Error && reason.constructor === Error && reason.message !== "workbook" ? reason.message : "Unable to read this workbook. Export a fresh .xlsx file and try again.");
    } finally {
      setBusy(false);
    }
  }
  return <details className={s.box}>
    <summary>Compare your Azure Pricing Calculator export</summary>
    <p>In <a href="https://azure.microsoft.com/pricing/calculator/" target="_blank" rel="noopener noreferrer">Azure Pricing Calculator ↗</a>, price the same Linux VMs and disks in Canada Central. Choose pay as you go and USD, then export to Excel.</p>
    <label className={s.file}>Calculator export (.xlsx, up to 2 MB)
      <input type="file" accept=".xlsx" disabled={busy || applied} onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void read(file);
      }}/>
    </label>
    <small>The workbook stays in this browser. It is excluded from shared links.</small>
    {busy && <p role="status">Reading the export…</p>}
    {error && <p role="alert" className="warn">{error}</p>}
    {quote && <>
      <div className={s.totals} aria-live="polite">
        <div>Workbook monthly<strong>{amount(quote.monthlyTotal, quote.currency)}</strong></div>
        <div>Workbook upfront<strong>{amount(quote.upfrontTotal, quote.currency)}</strong></div>
        <div>Demo VMs and disks / mo<strong>{amount(monthly, "USD")}</strong></div>
      </div>
      <ul className={s.items} aria-label="Calculator service charges">
        {quote.lines.map(line => <li key={line.lineOrder}>
          <div><strong>{line.service}</strong> · {line.region || "Region unspecified"}
            <small>{line.label}</small></div>
          <div>{amount(line.monthlyCost, quote.currency)} / mo
            {Number(line.upfrontCost) !== 0 && <small>{amount(line.upfrontCost, quote.currency)} upfront</small>}</div>
        </li>)}
      </ul>
      {issue ? <p className="warn" role="status">{issue}</p> : <>
        <p role="status"><b>{delta ? amount(Math.abs(delta)/100, "USD") + (delta > 0 ? " more" : " less") + " per month" : "The monthly amounts match"}</b> compared with the demo app VMs and disks only. Check sizes, hours and quantity before replacing this subtotal.</p>
        {!applied && <label className={s.confirm}><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>
          This pay-as-you-go export covers only the app VMs and disks. It excludes AI, Fabric and virtual desktops.</label>}
      </>}
      <div className="btn-row">
        {!issue && !applied && <button type="button" className="btn primary" disabled={!confirmed} onClick={() => onApply(Number(quote.monthlyTotal))}>Use workbook monthly total</button>}
        <button type="button" className="btn" onClick={clear}>{applied ? "Reset and remove workbook" : "Remove workbook"}</button>
      </div>
    </>}
  </details>;
}
