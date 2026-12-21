"use client";

import { useEffect, useId, useRef, useState } from "react";
import { readBudget, type BudgetFile } from "../../scripts/hub-demo/budget";
import { estimate, type Estimate } from "../../scripts/hub-demo/model";
import { readSheets, WorkbookError } from "../../scripts/hub-demo/read-xlsx";
import type { Workbook } from "@/lib/architecture/costs";
import { useDisplayFormat } from "@/lib/display-client";
import { CURRENCIES } from "@/lib/pricing/types";
import s from "./architecture-workbook.module.css";

export type LibraryFile = { plan?: BudgetFile; workbook?: Workbook };
type Review =
  | { kind: "plan"; plan: BudgetFile }
  | { kind: "payg"; book: Estimate }
  | { kind: "reset" }
  | { kind: "error"; message: string };

const titles = {
  plan: "Open architecture budgets",
  payg: "Confirm pay-as-you-go costs",
  reset: "Close this workbook?",
  error: "Workbook not applied",
};

export function ArchitectureWorkbook({ active, onApply }: {
  active: boolean; onApply: (next: LibraryFile) => void;
}) {
  const { money } = useDisplayFormat();
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [review, setReview] = useState<Review>();
  const [currency, chooseCurrency] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (review) dialog.current?.showModal();
  }, [review]);

  // The reader operates on the selected File in this tab. Only an explicit
  // confirmation replaces the current file, its assignments and budget edits.
  async function open(file: File) {
    setBusy(true);
    try {
      const sheets = await readSheets(file);
      const plan = readBudget(sheets, file.name);
      if (plan) {
        setReview({ kind: "plan", plan });
      } else {
        const book = await estimate(file, sheets);
        chooseCurrency(book.currency);
        setReview({ kind: "payg", book });
      }
    } catch (error) {
      setReview({
        kind: "error",
        message: error instanceof WorkbookError ? error.message : "Choose an unprotected Azure PAYG or Meridian budget workbook (.xlsx, up to 15 MB).",
      });
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!review || review.kind === "error") return;
    if (review.kind === "payg" && !CURRENCIES.some(code => code === currency)) return;
    dialog.current?.close();
    if (review.kind === "plan") onApply({ plan: review.plan });
    else if (review.kind === "payg") {
      const { name, lines } = review.book;
      onApply({ workbook: { name, lines, currency } });
    } else onApply({});
  }

  return <>
    <div className={s.actions}>
      {active && <button type="button" className="btn" disabled={busy} onClick={() => setReview({ kind: "reset" })}>Close workbook</button>}
      <input type="file" ref={input} accept=".xlsx" hidden aria-label="Azure PAYG or Meridian budget workbook"
        disabled={busy} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void open(file);
        }} />
      <button type="button" className="btn primary" disabled={busy} onClick={() => input.current?.click()}
        title="Read an Azure PAYG or Meridian budget workbook in this tab (.xlsx, up to 15 MB)">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
          <path d="M4 12V5h6l2 3h8v4M4 12h18l-3 7H2z" />
        </svg>
        {busy ? "Reading locally…" : active ? "Change workbook" : "Open workbook"}
      </button>
    </div>
    <dialog ref={dialog} className={s.review} aria-labelledby={titleId} onClose={() => setReview(undefined)}>
      {review && <>
        <h2 id={titleId}>{titles[review.kind]}</h2>
        {review.kind === "error" && <>
          <p role="alert">{review.message}</p>
          <p>{active ? "Your current workbook and assignments are unchanged." : "Your library is unchanged."}</p>
        </>}
        {review.kind === "plan" && <>
          <p><b>{review.plan.name}</b></p>
          <div className={s.summary}><span>{Object.keys(review.plan.data).length} designs</span>
            <strong>{review.plan.overrides} monthly overrides</strong></div>
          <p>Use USD amounts from Costs and tags from Guidance. A blank override uses the workbook’s sample amount.</p>
        </>}
        {review.kind === "payg" && <>
          <p><b>{review.book.name}</b></p>
          <div className={s.summary}>
            <span>{review.book.lines.length} service {review.book.lines.length === 1 ? "line" : "lines"}</span>
            <strong>{money(review.book.total, currency)} / month</strong>
          </div>
          {review.book.currency ? <p>Workbook currency · <b>{review.book.currency}</b></p> :
            <label>Which currency did you select in Azure Pricing Calculator?
              <select value={currency} onChange={e => chooseCurrency(e.target.value)}>
                <option value="">Choose currency</option>
                {CURRENCIES.filter(code => !review.book.dollar || ["USD", "CAD", "AUD", "SGD", "NZD", "BRL"].includes(code))
                  .map(code => <option key={code}>{code}</option>)}
              </select>
            </label>}
          <p>Confirm the source currency and pay-as-you-go pricing. Some exports omit reservations and savings plans.
            Meridian keeps the original amounts without converting them.</p>
        </>}
        {review.kind !== "error" && <p>
          {review.kind === "reset" ? "Closing restores the reference costs." : "The file stays in this tab."}{" "}
          This clears current edits and assignments. Export any changes before continuing or leaving the page.
        </p>}
        <div className={s.actions}>
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            {review.kind === "error" ? "Dismiss" : "Cancel"}
          </button>
          {review.kind !== "error" && <button type="button" className="btn primary" onClick={apply}
            disabled={review.kind === "payg" && !currency}>
            {review.kind === "plan" ? "Load budgets" : review.kind === "payg" ? "Confirm PAYG" : "Restore reference costs"}
          </button>}
        </div>
      </>}
    </dialog>
  </>;
}
