"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import type { PricePreview } from "@/lib/price-watch";
import { costSheet } from "@/lib/pricing/engine";
import type { EstimateDocument } from "@/lib/pricing/types";
import { api } from "./api";
import { usePriceComparison } from "./price-comparison";
import styles from "./sheet-price-dialog.module.css";

export type SavedSheet = { document: EstimateDocument; revision: string; permission: string };

type Props = {
  id: string;
  saved: EstimateDocument;
  revision: string;
  onClose: () => void;
  onSaved: (sheet: SavedSheet) => void;
};

export function SheetPriceDialog({ id, saved, revision, onClose, onSaved }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<PricePreview>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const sheetUrl = `/api/sheets/${encodeURIComponent(id)}`;
  const { dateTime } = useDisplayFormat();

  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    const controller = new AbortController();
    const { signal } = controller;
    void api<PricePreview>(`${sheetUrl}/price-check`, { method: "POST", signal })
      .then(result => {
        if (signal.aborted) return;
        if (result.revision !== revision) {
          setError("This sheet has changed. Reload it to compare against the latest saved version.");
          return;
        }
        setPreview(result);
      })
      .catch((reason: Error) => { if (!signal.aborted) setError(reason.message); });
    return () => { controller.abort(); dialog.close(); };
  }, [sheetUrl, revision]);

  async function confirm() {
    if (!preview || saving) return;
    setSaving(true);
    try {
      const { sheet } = await api<{ sheet: SavedSheet }>(sheetUrl, {
        method: "PATCH",
        body: JSON.stringify({ document: preview.document, expectedRevision: preview.revision }),
      });
      onSaved(sheet);
    } catch (reason) {
      setSaving(false);
      setError(reason instanceof Error ? reason.message : "Could not save prices. Reload to check your sheet.");
    }
  }

  const kept = preview ? Object.keys(preview.kept).length : 0;
  const matched = preview ? saved.items.length - kept : 0;
  return (
    <dialog className={styles.dialog} ref={modal} aria-labelledby="sheet-price-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <header>
        <h2 id="sheet-price-title">Refresh Azure pricing</h2>
        <button type="button" aria-label="Close" className="icon-btn" disabled={saving} onClick={onClose}>×</button>
      </header>
      <div className={styles.body}>
        {!preview && !error ? <p role="status">Checking Azure retail prices for {saved.name}…</p> : null}
        {preview && (
          <>
            <p className="muted">{saved.name} · {saved.currency} · Checked {dateTime(preview.checkedAt)}</p>
            <p role="status">
              <strong>{matched} of {saved.items.length} lines verified · {preview.changes.length} changed</strong>
              {kept > 0 && <span className="warn"> · {kept} kept as saved</span>}
            </p>
            <Comparison saved={saved} preview={preview} />
            {!!preview.warnings.length && (
              <details>
                <summary>Azure pricing notes ({preview.warnings.length})</summary>
                <ul>{preview.warnings.map(text => <li key={text}>{text}</li>)}</ul>
              </details>
            )}
          </>
        )}
      </div>
      <footer>
        {error ? <p className="warn" role="alert">{error}</p> :
          preview ? <p className="muted">{matched ? "Only verified rates and their pricing dates will be updated. Your sheet stays unchanged until you save." : "No live rates were verified. Your sheet is unchanged."}</p> : null}
        <div className="btn-row">
          <button className="btn" type="button" disabled={saving} onClick={onClose}>Cancel</button>
          {preview && <button className="btn primary" type="button" disabled={!matched || saving || !!error} onClick={() => void confirm()}>
            {saving ? "Saving…" : "Save refreshed prices"}
          </button>}
        </div>
      </footer>
    </dialog>
  );
}

function Comparison({ saved, preview }: { saved: EstimateDocument; preview: PricePreview }) {
  const { currency } = saved;
  const before = useMemo(() => costSheet(saved), [saved]);
  const after = useMemo(() => costSheet(preview.document), [preview]);
  const [period, setPeriod] = useState<"monthly" | "annual" | "upfront">("monthly");
  const [limit, setLimit] = useState(50);
  const rows = useMemo(() => {
    const changed = new Set(preview.changes.map(c => c.index));
    return saved.items.map((line, index) => ({
      line, index, kept: preview.kept[index], changed: changed.has(index),
      priority: changed.has(index) ? 0 : preview.kept[index] ? 1 : 2,
    })).sort((a, b) => a.priority - b.priority);
  }, [preview, saved]);
  const { heading, row } = usePriceComparison(currency);
  return (
    <>
      <table className={styles.table} aria-label="Sheet totals including support and discounts">
        {heading("Sheet total")}
        <tbody>
          {row("monthly", "Monthly", before.monthly, after.monthly)}
          {row("annual", "Annual", before.annual, after.annual)}
          {row("upfront", "Upfront", before.upfront, after.upfront)}
          {row("3y", "3-year total", before.tco3y, after.tco3y)}
          {(before.supportMonthly > 0 || after.supportMonthly > 0 || before.supportUnavailable || after.supportUnavailable) &&
            row("support", "Support / mo", before.supportUnavailable ? null : before.supportMonthly, after.supportUnavailable ? null : after.supportMonthly)}
        </tbody>
      </table>
      <p className="muted">Totals include priced support and the saved {saved.eaDiscountPct}% discount on eligible charges. Annual costs exclude upfront payments.</p>
      {(before.supportUnavailable || after.supportUnavailable) && <p className="warn">Support is excluded wherever the exchange rate is unavailable.</p>}
      {(before.unpricedCount > 0 || after.unpricedCount > 0) && (
        <p className="warn">Totals exclude unpriced lines ({before.unpricedCount} before, {after.unpricedCount} after). A dash means a value is unavailable.</p>
      )}
      <div className={styles.toolbar}>
        <h3>Line items</h3>
        <select className="text-input" aria-label="Compare line costs" value={period} onChange={event => setPeriod(event.target.value as typeof period)}>
          <option value="monthly">Monthly</option>
          <option value="annual">Annual</option>
          <option value="upfront">Upfront</option>
        </select>
      </div>
      <table className={styles.table} aria-label={`Line items by ${period} cost`}>
        {heading("Service")}
        <tbody>
          {rows.slice(0, limit).map(({ line, index, kept, changed }) => {
            const a = before.lines[index], b = after.lines[index];
            let status = "Unchanged";
            if (kept) status = `Kept · ${kept}`;
            else if (a.unpriced) status = "Newly priced";
            else if (changed) {
              status = a.monthly === b.monthly ? "Upfront changed" : a.upfront === b.upfront ? "Monthly changed" : "Monthly and upfront changed";
            }
            return row(index, <>{line.role}<small>{line.region}{line.sku ? ` · ${line.sku}` : ""}</small><small className={kept ? "warn" : ""}>{status}</small></>,
              a.unpriced ? null : a[period], b.unpriced ? null : b[period]);
          })}
        </tbody>
      </table>
      {limit < rows.length && <button className="btn" type="button" onClick={() => setLimit(limit + 50)}>Show more ({limit} of {rows.length})</button>}
    </>
  );
}
