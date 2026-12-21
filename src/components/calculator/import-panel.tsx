"use client";

import { useDisplayFormat } from "../../lib/display-client";
import { useEffect, useRef, useState } from "react";
import type { Books, SourceBook } from "@/lib/calculator/imports";
import { PLAN_LABEL, type PlanOption } from "@/lib/commitment-plan";
import type { ParsedEstimate } from "@/lib/estimates/parser";
import { visibleServiceLines } from "@/lib/estimates/line-display";
import { CURRENCIES } from "@/lib/pricing/types";
import { api } from "../api";
import { useConfirm } from "../confirm-dialog";
import { Icon } from "./icons";
import { CostField } from "../cost-field";
import s from "./import-panel.module.css";

type Props = {
  books: Books;
  onImport: (model: PlanOption, book: SourceBook) => string | null;
  onRemove: (model: PlanOption) => void;
};
type Saved = { id: string; name: string; currentVersion: number; currency: string };
type Opened = {
  id: string;
  role: string;
  name: string;
  pricingHidden: boolean;
  status: string;
  version: Pick<ParsedEstimate, "currency" | "monthlyTotal" | "upfrontTotal" | "agreement" | "summaryOnly"> &
    { versionNumber: number; originalPricingDate: string | null };
  lines: ParsedEstimate["lines"];
};
const alternatives: PlanOption[] = ["ri-1", "ri-3", "sp-1", "sp-3"];
const title = (model: PlanOption) => model === "payg" ? "PAYG" : PLAN_LABEL[model];

async function preview(file: File, signal: AbortSignal): Promise<SourceBook> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Choose a Microsoft Azure Pricing Calculator .xlsx export.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Choose a workbook under 15 MB.");
  const form = new FormData();
  form.set("file", file);
  const response = await fetch("/api/estimates/preview", { method: "POST", body: form, signal });
  if (response.status >= 500) throw new Error("Workbook preview is temporarily unavailable.");
  const result: { ok: boolean; kind?: string; estimate?: ParsedEstimate; error?: string } | null = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new Error(result?.error || "Could not read this workbook.");
  if (result.kind !== "single" || !result.estimate || result.estimate.summaryOnly) {
    throw new Error("Choose one itemized estimate from Azure Pricing Calculator.");
  }
  const { name, currency, monthlyTotal, upfrontTotal, createdUtc, lines, agreement } = result.estimate;
  return { name, fileName: file.name, currency, monthlyTotal, upfrontTotal, createdUtc, lines, agreement };
}

async function openSaved(item: Saved, signal: AbortSignal): Promise<SourceBook> {
  const data = await api<Opened>(`/api/estimates/${encodeURIComponent(item.id)}?v=${item.currentVersion}`, { signal, cache: "no-store" });
  if (data.id !== item.id || data.role !== "owner" || data.pricingHidden !== false || data.status !== "active") {
    throw new Error("Prices for this estimate are unavailable.");
  }
  const { currency, monthlyTotal, upfrontTotal, originalPricingDate, agreement, versionNumber, summaryOnly } = data.version;
  if (versionNumber !== item.currentVersion || summaryOnly) throw new Error("Choose an available version with itemized services.");
  return {
    name: data.name, fileName: `${data.name} · v${versionNumber}`, currency, monthlyTotal, upfrontTotal,
    createdUtc: originalPricingDate, lines: visibleServiceLines(data.lines), agreement,
  };
}

export function ImportPanel({ books, onImport, onRemove }: Props) {
  const { money: formatMoney } = useDisplayFormat();
  const [chooser, setChooser] = useState<PlanOption | null>(null);
  const [estimates, setEstimates] = useState<Saved[]>([]);
  const [pending, setPending] = useState<{ model: PlanOption; book: SourceBook } | null>(null);
  const [currency, setCurrency] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    request.current = new AbortController();
    const { signal } = request.current;
    setBusy(true);
    setError("");
    try {
      await task(signal);
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : "Could not read this estimate.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  function accept(model: PlanOption, book: SourceBook) {
    setChooser(null);
    if (!book.lines?.length) return setError("Use an estimate with itemized service lines.");
    if (!book.currency) {
      setCurrency("");
      setPending({ model, book });
      return;
    }
    if (!CURRENCIES.some((code) => code === book.currency)) return setError("This currency is unavailable. Export the estimate in a supported currency.");
    setPending(null);
    setError(onImport(model, book) ?? "");
  }

  function choose(model: PlanOption) {
    void run(async (signal) => {
      const result = await api<{ estimates: Saved[] }>("/api/estimates?tab=mine", { signal, cache: "no-store" });
      if (signal.aborted) return;
      setEstimates(result.estimates);
      setChooser(model);
    });
  }

  function card(model: PlanOption) {
    const book = books[model];
    const disabled = busy || !!pending || !!chooser;
    return (
      <div key={model} className={model === "payg" ? s.baseline : s.term}>
        <div className={s.label}>
          {book && <Icon name="check" size={16} />}
          <strong>{model === "payg" ? "Pay as you go (PAYG)" : title(model)}</strong>
        </div>
        {book ? (
          <>
            <div className={s.source}>
              <strong>{book.fileName}</strong>
              <span>{book.currency} · {book.lines.length} {book.lines.length === 1 ? "line" : "lines"}{book.agreement ? ` · ${book.agreement}` : ""}</span>
            </div>
            <div className={s.totals}>
              <span>Monthly <b>{formatMoney(book.monthlyTotal, book.currency!)}</b></span>
              <span>Upfront <b>{formatMoney(book.upfrontTotal, book.currency!)}</b></span>
            </div>
            <button className={s.link} disabled={disabled} aria-label={`Remove ${title(model)} workbook`} onClick={() => confirm({
              title: model === "payg" ? "Clear the model, baseline and comparisons?" : "Remove this comparison?",
              item: book.fileName,
              detail: model === "payg"
                ? "will be removed with its service layout and comparisons. Original files and saved estimates will remain available."
                : "will be removed from this draft. Original files and saved estimates will remain available.",
              confirmLabel: "Remove",
              onConfirm: () => { setError(""); onRemove(model); },
            })}>Remove</button>
          </>
        ) : (
          <div className={s.actions}>
            <label className={`btn ${model === "payg" ? "primary" : ""} ${s.file}`}>
              <Icon name="sheet" size={17} /> {model === "payg" ? "Upload PAYG workbook" : "Upload .xlsx"}
              <input type="file" aria-describedby={model === "payg" ? "calc-import-payg" : "calc-import-term"} aria-label={`Upload ${title(model)} workbook`} accept=".xlsx" disabled={disabled}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void run(async (signal) => {
                    const book = await preview(file, signal);
                    if (!signal.aborted) accept(model, book);
                  });
                }} />
            </label>
            <button className={s.link} disabled={disabled} onClick={() => choose(model)}
              aria-label={model === "payg" ? "Use saved estimate" : `Use saved estimate for ${title(model)}`}>Use saved estimate</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <section className={s.panel} aria-label="Azure Pricing Calculator workbooks">
        {!books.payg && <div>
          <h2>Start with your Azure estimate</h2>
          <p id="calc-import-payg">Give each service a unique name in <a href="https://azure.microsoft.com/en-us/pricing/calculator/" target="_blank" rel="noreferrer">Azure Pricing Calculator</a>. Export the PAYG estimate to Excel, then add the itemized .xlsx file here. For example, start with Orders-PAYG.xlsx. Uploads are read for this draft only.</p>
        </div>}
        {card("payg")}
        {books.payg && <>
          <div>
            <h3>Compare commitments · optional</h3>
            <p id="calc-import-term">Keep names, quantities, regions, configuration and currency identical. Change only the purchase option. For example, add a one-year reservation export to the one-year reservation slot.</p>
          </div>
          <div className={s.options}>{alternatives.map(card)}</div>
        </>}
        {chooser && <div className={s.prompt}>
          {estimates.length ? <CostField label={"Saved estimate for " + title(chooser)} help="Open the latest version of an active estimate you own." example="Orders · v2 · CAD opens version 2 in Canadian dollars.">
            <select className="text-input" aria-label="Saved estimate" value="" disabled={busy} onChange={(event) => {
              const item = estimates.find((row) => row.id === event.target.value);
              if (item) void run(async (signal) => {
                const book = await openSaved(item, signal);
                if (!signal.aborted) accept(chooser, book);
              });
            }}>
              <option value="">Choose an active estimate</option>
              {estimates.map((item) => <option key={item.id} value={item.id}>{item.name} · v{item.currentVersion} · {item.currency}</option>)}
            </select>
          </CostField> : <span>You have no active saved estimates. Upload an itemized workbook instead.</span>}
          <button className="btn" disabled={busy} onClick={() => { setChooser(null); setError(""); }}>Cancel</button>
        </div>}
        {pending && <div className={s.prompt}>
          <CostField label={"Confirm the currency in " + pending.book.fileName} help="Use the workbook’s currency. This choice does not convert prices." example="For amounts in Canadian dollars, choose CAD.">
            <select className="text-input" aria-label="Confirm workbook currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="">Choose currency</option>
              {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
            </select>
          </CostField>
          <button className="btn primary" disabled={!currency} onClick={() => accept(pending.model, { ...pending.book, currency })}>Use workbook</button>
          <button className="btn" onClick={() => setPending(null)}>Cancel</button>
        </div>}
        {busy && <p role="status">Reading estimate…</p>}
        {error && <p role="alert" className={s.error}>{error}</p>}
        <small>Workbook totals include the original charges. The model uses itemized services only, so support and other summary charges can make totals differ.</small>
      </section>
      {dialog}
    </>
  );
}
