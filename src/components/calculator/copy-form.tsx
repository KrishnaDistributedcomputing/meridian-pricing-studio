import { useDisplayFormat } from "../../lib/display-client";
import { useState } from "react";
import type { Draft } from "@/lib/calculator-builder";
import { importedLine, type Books } from "@/lib/calculator/imports";
import { Field } from "../ui";
import s from "./builder.module.css";

type Props = { books: Books; initial: Draft; editing: boolean; onSave: (draft: Draft) => void; onCancel: () => void };

export function CopyForm({ books, initial, editing, onSave, onCancel }: Props) {
  const { money: formatMoney } = useDisplayFormat();
  const [draft, set] = useState(initial);
  const line = importedLine(books, initial);
  const book = books.payg!;
  const price = Number(book.lines[Number(initial.service.id)].monthlyCost);
  const count = Number(draft.quantity);
  return (
    <form className={s.form} onSubmit={(event) => {
      event.preventDefault();
      if (draft.role.trim() && Number.isInteger(count) && count >= 1 && count <= 1000000) onSave(draft);
    }}>
      <h2>{line.service}</h2>
      <p>{line.region} · {formatMoney(price, book.currency!)} per exported configuration per month</p>
      <div className={s.fields}>
        <Field label="Workload name"><input className="text-input" value={draft.role} required maxLength={100} onChange={(e) => set({ ...draft, role: e.target.value })} /></Field>
        <Field label="Copies of this configuration"><input className="text-input" type="number" value={draft.quantity} required min={1} max={1000000} step={1} onChange={(e) => set({ ...draft, quantity: e.target.value })} /></Field>
        <div className={s.full}>
          <p>One copy includes the original quantity and usage. Use a new calculator export for a different SKU or usage profile.</p>
          <div className={s.chips}>{line.settings.slice(1).map(({ label, value }) => <span key={label}>{label} <b>{value}</b></span>)}</div>
          <Field label="Notes (optional)"><textarea className="text-input" maxLength={600} value={draft.notes} onChange={(e) => set({ ...draft, notes: e.target.value })} /></Field>
        </div>
      </div>
      <div className={s.formActions}>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary" disabled={!draft.role.trim()} type="submit">{editing ? "Save changes" : "Add to estimate"}</button>
      </div>
    </form>
  );
}
