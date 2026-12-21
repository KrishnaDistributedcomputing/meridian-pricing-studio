import Link from "next/link";
import { useState } from "react";
import type { BomLine, EstimateDocument, SheetCost } from "@/lib/pricing/types";
import type { WorkDraft } from "@/lib/azure/resolve";
import { useDisplayFormat } from "@/lib/display-client";
import type { NumberField } from "@/lib/pricing/line-input";
import type { ConfirmAsk } from "../confirm-dialog";
import { PAGE_SIZES, type SortState } from "../data-table";
import { BomRow } from "./bom-row";
import { bomView, groupKey, type GroupBy } from "./bom-view";

type Props = {
  active: boolean;
  id: string;
  doc: EstimateDocument;
  cost: SheetCost;
  readOnly: boolean;
  onAdd: () => void;
  confirm: (ask: ConfirmAsk) => void;
  updateItems: (edit: (items: BomLine[]) => BomLine[]) => void;
  patchLine: (id: string, patch: Partial<BomLine>) => void;
  invalid: ReadonlyMap<string, Partial<Record<NumberField, string>>>;
  changeNumber: (line: BomLine, field: NumberField, value: string) => void;
  requoteLine: (line: BomLine, draftPatch: WorkDraft) => void;
};

export function BomTable({
  active, id, doc, cost, readOnly, onAdd, confirm, updateItems, patchLine, invalid, changeNumber, requoteLine,
}: Props) {
  const { money: formatMoney } = useDisplayFormat();
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("none");
  const [open, setOpen] = useState<string | null>(null);
  // The line list can be sorted and paged for reading; the sheet's own line order never changes.
  const [lineSort, setLineSort] = useState<SortState>(null);
  const [linePage, setLinePage] = useState(1);
  const [linePageSize, setLinePageSize] = useState<number>(PAGE_SIZES[1]);

  // Keep table controls and the expanded row when the user visits another FinOps tab.
  if (!active) return null;
  const { groups, total, linePages, currentLinePage, canReorder } = bomView(doc.items, cost, {
    query, groupBy, sort: lineSort, page: linePage, pageSize: linePageSize,
  });
  const toggleLineSort = (key: string, numeric: boolean) => {
    setLinePage(1);
    setLineSort((previous) => (previous?.key === key ? (previous.dir === (numeric ? "desc" : "asc") ? { key, dir: numeric ? "asc" : "desc" } : null) : { key, dir: numeric ? "desc" : "asc" }));
  };
  const lineHead = (key: string, label: string, numeric: boolean) => {
    const active = lineSort?.key === key ? lineSort.dir : null;
    return (
      <button type="button" className={`bom-sort${active ? " sorted" : ""}`} aria-label={`Sort lines by ${label.toLowerCase()}`} aria-pressed={Boolean(active)} onClick={() => toggleLineSort(key, numeric)}>
        {label} <span className="sort-mark" aria-hidden="true">{active === "asc" ? "▲" : active === "desc" ? "▼" : "↕"}</span>
      </button>
    );
  };

  const move = (from: number, to: number) => {
    if (from === to || readOnly || !canReorder || !Number.isInteger(from) || from < 0 || from >= doc.items.length || to < 0) return;
    updateItems(current => {
      const items = [...current];
      const [row] = items.splice(from, 1);
      items.splice(to, 0, row);
      return items;
    });
  };

  return (
    <>
      <div className="bom-tools">
        {readOnly ? null : <button type="button" className="btn primary" onClick={onAdd}>Add a service</button>}
        <input className="text-input bom-filter" aria-label="Filter this BOM" placeholder="Filter this BOM" value={query} onChange={(event) => { setQuery(event.target.value); setLinePage(1); }} />
        <select className="text-input bom-group" aria-label="Group lines by" value={groupBy} onChange={(event) => setGroupBy(event.target.value as typeof groupBy)}>
          <option value="none">No grouping</option>
          <option value="service">Group by service</option>
          <option value="tag">Group by tag</option>
        </select>
        <span className="muted num">{total} of {doc.items.length}</span>
      </div>
      <div className="bom card flat">
        <div className="bom-head">
          <span />
          <span>{lineHead("line", "Line", false)}</span>
          <span>{lineHead("upfront", "Upfront", true)}</span>
          <span>{lineHead("monthly", "Monthly", true)}</span>
          <span>{lineHead("annual", "Annual", true)}</span>
        </div>
        {groups.map((group) => (
          <div key={group.label}>
            {groupBy !== "none" ? (
              <div className="group-head">
                <span>{group.label}</span>
                <span>
                  <span className="num">{formatMoney(group.rows.reduce((sum, row) => sum + (cost.lines[row.index]?.monthly ?? 0), 0), doc.currency)} / month</span>
                  {readOnly ? null : (
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => {
                        const mode = groupBy;
                        const count = doc.items.filter((line) => groupKey(line, mode) === group.label).length;
                        confirm({
                          title: "Delete group",
                          item: group.label,
                          detail: `All ${count} line ${count === 1 ? "item" : "items"} in this group are removed from the what-if sheet.`,
                          onConfirm: () => updateItems(items => items.filter(line => groupKey(line, mode) !== group.label)),
                        });
                      }}
                    >
                      Delete group
                    </button>
                  )}
                </span>
              </div>
            ) : null}
            {group.rows.map(({ line, index }) => (
              <BomRow
                key={line.id}
                sheetId={id}
                index={index}
                line={line}
                cost={cost.lines[index]}
                currency={doc.currency}
                sheetTerms={doc}
                expanded={open === line.id}
                readOnly={readOnly}
                draggable={canReorder && !readOnly}
                onOpen={() => setOpen(open === line.id ? null : line.id)}
                onChange={(patch) => patchLine(line.id, patch)}
                invalid={invalid.get(line.id)}
                onNumber={(field, value) => changeNumber(line, field, value)}
                onRequote={(patch) => requoteLine(line, patch)}
                onDuplicate={() => updateItems(items => [...items.slice(0, index + 1), { ...line, id: crypto.randomUUID(), role: `${line.role} copy` }, ...items.slice(index + 1)])}
                onDelete={() => confirm({
                  title: "Delete line",
                  item: line.role || line.serviceName || "This line",
                  detail: "It is removed from this what-if sheet. The sheet saves without it.",
                  onConfirm: () => updateItems(items => items.filter(item => item.id !== line.id)),
                })}
                onDrop={(from) => move(from, index)}
              />
            ))}
          </div>
        ))}
        {doc.items.length === 0 ? <p className="pad muted">This sheet is empty. Use <b>Add a service</b> above, or start from a sample architecture on <Link href="/studio">New estimate</Link>.</p> : null}
      </div>
      {lineSort ? <p className="muted small bom-sort-note">Sorted for reading only; the sheet keeps its own line order. <button type="button" className="text-btn" onClick={() => setLineSort(null)}>Back to sheet order</button></p> : null}
      {total > PAGE_SIZES[0] ? (
        <nav className="pager" aria-label="Pages of lines">
          <span className="pager-count">{(currentLinePage - 1) * linePageSize + 1}–{Math.min(currentLinePage * linePageSize, total)} of {total} lines</span>
          <label className="pager-size">
            <span>Per page</span>
            <select className="text-input" value={linePageSize} onChange={(event) => { setLinePageSize(Number(event.target.value)); setLinePage(1); }}>
              {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
          <div className="pager-buttons">
            <button type="button" className="btn quiet" disabled={currentLinePage <= 1} onClick={() => setLinePage(currentLinePage - 1)}>Previous</button>
            <span className="pager-page">Page {currentLinePage} of {linePages}</span>
            <button type="button" className="btn quiet" disabled={currentLinePage >= linePages} onClick={() => setLinePage(currentLinePage + 1)}>Next</button>
          </div>
        </nav>
      ) : null}
    </>
  );
}
