"use client";

import { useEffect, useRef, useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import type { Movement, RefreshReview } from "@/lib/estimates/refresh";
import { decimalAdd } from "@/lib/estimates/money";
import { api } from "./api";
import { usePriceComparison } from "./price-comparison";
import styles from "./sheet-price-dialog.module.css";

type Props = {
  id: string; name: string; version: number;
  lines: Array<{ service: string; region: string; sku: string; label: string }>;
  onClose: () => void; onSaved: (version: number) => void;
};

export function EstimateRefresh({ id, name, version, lines, onClose, onSaved }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<RefreshReview>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const url = "/api/estimates/" + encodeURIComponent(id) + "/refresh/";
  const { dateTime } = useDisplayFormat();

  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    const controller = new AbortController();
    const { signal } = controller;
    void api<{ review: RefreshReview }>(url + "preview", {
      method: "POST", signal, body: JSON.stringify({ expectedVersion: version }),
    }).then((result) => { if (!signal.aborted) setReview(result.review); })
      .catch((reason: Error) => { if (!signal.aborted) setError(reason.message); });
    return () => { controller.abort(); dialog.close(); };
  }, [url, version, attempt]);

  async function save() {
    if (!review || saving || error || review.blocked) return;
    setSaving(true);
    try {
      const result = await api<{ version: number }>(url + "save", {
        method: "POST", body: JSON.stringify({ expectedVersion: review.version, checkedAt: review.checkedAt, fingerprint: review.fingerprint }),
      });
      onSaved(result.version);
    } catch (reason) {
      setSaving(false);
      setError(reason instanceof Error ? reason.message : "Refresh failed. Reload to check the current version.");
    }
  }
  return <dialog ref={modal} aria-labelledby="refresh-estimate" className={styles.dialog}
    onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
    <header>
      <h2 id="refresh-estimate">Refresh Azure pricing</h2>
      <button type="button" className="icon-btn" onClick={onClose} disabled={saving} aria-label="Close">×</button>
    </header>
    <div className={styles.body}>
      <p className="muted">{name} · v{version}{review && " · " + review.currency + " · Checked " + dateTime(review.checkedAt)}</p>
      {!review && !error && <p role="status">Checking the current Azure retail rates…</p>}
      {review && <ReviewTable review={review} lines={lines} />}
    </div>
    <footer>
      {error ? <p role="alert" className="warn">{error}</p> :
        review && <p className="muted" role="status">{review.blocked || "Saving creates a new version. The original workbook and any Azure link remain on the earlier version."}</p>}
      <div className="btn-row">
        <button className="btn" type="button" disabled={saving} onClick={onClose}>Cancel</button>
        {error && <button className="btn" type="button" onClick={() => { setReview(undefined); setError(""); setAttempt(attempt + 1); }}>Check again</button>}
        {review && !error && <button type="button" className="btn primary" disabled={saving || !!review.blocked} onClick={() => void save()}>
          {saving ? "Rechecking and saving…" : "Save as version " + (version + 1)}
        </button>}
      </div>
    </footer>
  </dialog>;
}

function annualize(value: string | null) {
  return value == null ? null : decimalAdd(Array<string>(12).fill(value));
}

function ReviewTable({ review, lines }: { review: RefreshReview; lines: Props["lines"] }) {
  const [period, setPeriod] = useState<"monthly" | "annual" | "upfront">("monthly");
  const [limit, setLimit] = useState(50);
  const { row, heading } = usePriceComparison(review.currency);
  const { money } = useDisplayFormat();
  const total = (label: string, movement: Movement) => row(label, label, movement.before, movement.after, movement.delta);
  const entries = review.rows.map((item, index) => {
    const changed = Number(item.monthly.delta) !== 0 || Number(item.upfront.delta) !== 0;
    return { item, index, changed, rank: changed ? 0 : !item.matched ? 1 : 2 };
  }).sort((a, b) => a.rank - b.rank);
  const other = review.unallocated;
  return <>
    <p role="status"><strong>{review.matched} of {lines.length} lines verified · {review.changed} changed</strong>
      {review.matched < lines.length && <span className="warn"> · {lines.length - review.matched} kept as saved</span>}
    </p>
    <table className={styles.table} aria-label="Estimate totals">
      {heading("Estimate total")}
      <tbody>{total("Monthly", review.monthly)}{total("Annual", review.annual)}{total("Upfront", review.upfront)}</tbody>
    </table>
    <p className="muted" id="estimate-period-help">Compare recurring charges by month or year. A monthly increase of 10 adds 120 over 12 months at the same usage. Upfront shows one-time payments separately.</p>
    {Object.values(other).some((amount) => Number(amount) !== 0) && <p className="warn">
      Adjustments outside the service lines stay fixed. Monthly {money(other.monthly, review.currency)}, upfront {money(other.upfront, review.currency)}
      {Number(other.annual) !== 0 && ", additional annual adjustment " + money(other.annual, review.currency)}.
    </p>}
    <div className={styles.toolbar}>
      <h3>Line items</h3>
      <select className="text-input" aria-label="Compare line costs" aria-describedby="estimate-period-help" value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
        <option value="monthly">Monthly</option><option value="annual">Annual</option><option value="upfront">Upfront</option>
      </select>
    </div>
    <table className={styles.table} aria-label={"Line items by " + period + " cost"}>
      {heading("Service")}
      <tbody>{entries.slice(0, limit).map(({ item, index, changed }) => {
        const line = lines[index];
        const amounts = period === "upfront" ? item.upfront : item.monthly;
        const basis = period === "annual" ? annualize : (v: string | null) => v;
        const status = !item.matched ? "Kept" : !changed ? "Unchanged" : !Number(item.monthly.delta) ? "Upfront changed" : "Changed";
        return row(index, <>{line.service}<small>{[line.label.slice(0, 120), line.region, line.sku].filter(Boolean).join(" · ")}</small>
          <small className={item.matched ? "" : "warn"}>{status} · {item.reason}</small></>,
          basis(amounts.before), basis(amounts.after), basis(amounts.delta)!);
      })}</tbody>
    </table>
    {limit < entries.length && <button type="button" className="btn" onClick={() => setLimit(limit + 50)}>Show more ({limit} of {entries.length})</button>}
  </>;
}
