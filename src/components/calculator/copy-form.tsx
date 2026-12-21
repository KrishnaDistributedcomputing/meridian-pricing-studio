import { useDisplayFormat } from "../../lib/display-client";
import { useState } from "react";
import type { Draft } from "@/lib/calculator-builder";
import { importedLine, type Books } from "@/lib/calculator/imports";
import { CostField, CostHelpToggle } from "../cost-field";
import { copies } from "@/lib/calculator/field-guidance";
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
    <form data-cost-section className={s.form} onSubmit={(event) => {
      event.preventDefault();
      if (draft.role.trim() && Number.isInteger(count) && count >= 1 && count <= 1000000) onSave(draft);
    }}>
      <div className={s.row}><h2>{line.service}</h2><CostHelpToggle /></div>
      <p>{line.region} · {formatMoney(price, book.currency!)} per exported configuration per month</p>
      <div className={s.fields}>
        <CostField label="Workload name" help="Identify this copy on the canvas. The original workbook stays unchanged." example="Orders · second deployment">
          <input className="text-input" value={draft.role} required maxLength={100} onChange={(e) => set({ ...draft, role: e.target.value })} />
        </CostField>
        <CostField label="Copies of this configuration" help="Each copy repeats the exported quantity and usage." example="Two copies of a three-VM line model six VMs." presets={copies} onPick={quantity => set({ ...draft, quantity })}>
          <input className="text-input" type="number" value={draft.quantity} required min={1} max={1000000} step={1} onChange={(e) => set({ ...draft, quantity: e.target.value })} />
        </CostField>
        <div className={s.full}>
          <p>Use a new calculator export for a different SKU or usage profile.</p>
          <div className={s.chips}>{line.settings.slice(1).map(({ label, value }) => <span key={label}>{label} <b>{value}</b></span>)}</div>
          <CostField label="Notes (optional)" help="Explain why the same configuration is being repeated." example="Each branch uses one identical stack.">
            <textarea className="text-input" maxLength={600} value={draft.notes} onChange={(e) => set({ ...draft, notes: e.target.value })} />
          </CostField>
        </div>
      </div>
      <div className={s.formActions}>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary" disabled={!draft.role.trim()} type="submit">{editing ? "Save changes" : "Add to estimate"}</button>
      </div>
    </form>
  );
}
