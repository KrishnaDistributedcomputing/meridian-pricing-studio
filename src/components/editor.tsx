"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { forgetSheet, rememberSheet } from "@/lib/recent";
import { costSheet, isFabricAssumption, lineSupportsModel } from "@/lib/pricing/engine";
import { CURRENCIES, ENVIRONMENTS, ENVIRONMENT_LABEL, MODEL_SHORT, type BomLine, type Environment, type EstimateDocument, type PricingModel } from "@/lib/pricing/types";
import { formatPercent } from "@/lib/format";
import { useDisplayFormat } from "@/lib/display-client";
import { regionLabel, REGIONS } from "@/lib/azure/regions";
import { describeCurrentLine } from "@/lib/describe";
import { fieldRules, type NumberField } from "@/lib/pricing/line-input";
import { logicalQuantity, withLogicalQuantity, withRuntimeHours } from "@/lib/pricing/workload";
import { SheetQuotes, SheetSaves } from "./editor-state";
import type { QuoteResult, WorkDraft } from "@/lib/azure/resolve";
import { PAGE_SIZES, pageCount, sortRows, type SortState, type Sorters } from "./data-table";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { MailDialog } from "./sheet-mail-dialog";
import { MoreMenu } from "./more-menu";
import { SheetArchitecture } from "./architecture-catalog";
import { CostDiagram } from "./cost-diagram";
import { SheetPriceDialog, type SavedSheet } from "./sheet-price-dialog";
import { AddPanel } from "./configurators";
import { Donut } from "./charts";
import { Dialog, Field, Money, Percent, Tip } from "./ui";
import { CAPACITY_GUIDE_URL, capacityTips, costSteps } from "@/lib/vm-capacity";
import { environmentOf, isHourly } from "@/lib/finops/plan";
import { FinopsSummary, FinopsTabs, ForecastPanel, OptimizePanel, ReadinessPanel, ShowbackPanel, useFinops, type FinopsView } from "./finops-panels";

/** Reservation terms a pay-as-you-go line could move to, for the "Reservation available" hint. */
function reservable(line: BomLine, sheetHybridBenefit: boolean): string {
  if (line.model !== "payg") return "";
  const terms = (["ri-1m", "ri-1", "ri-3"] as const).filter((model) => lineSupportsModel(line, model, sheetHybridBenefit));
  return terms.map((model) => MODEL_SHORT[model]).join(", ");
}

const MODELS: PricingModel[] = ["payg", "ri-1m", "ri-1", "ri-3", "sp-1", "sp-3", "spot", "low"];

export function Editor({ id }: { id: string }) {
  return <SheetEditor key={id} id={id} />;
}

function SheetEditor({ id }: { id: string }) {
  const { money: formatMoney } = useDisplayFormat();
  const router = useRouter();
  const [doc, setDoc] = useState<EstimateDocument | null>(null);
  const [permission, setPermission] = useState("view");
  const [status, setStatus] = useState("Loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState<"none" | "service" | "tag">("none");
  const [open, setOpen] = useState<string | null>(null);
  // The line list can be sorted and paged for reading; the sheet's own line order never changes.
  const [lineSort, setLineSort] = useState<SortState>(null);
  const [linePage, setLinePage] = useState(1);
  const [linePageSize, setLinePageSize] = useState<number>(PAGE_SIZES[1]);
  const [shareOpen, setShareOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [previewSheet, setPreviewSheet] = useState<SavedSheet | null>(null);
  const { confirm, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<FinopsView>("bom");
  const invalid = useRef(new Map<string, Partial<Record<NumberField, string>>>());
  const latest = useRef<EstimateDocument | null>(null);
  const lastSaved = useRef<SavedSheet | null>(null);
  const [quotes] = useState(() => new SheetQuotes());
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saves] = useState(() => new SheetSaves(async (document) => {
    const { sheet } = await api<{ sheet: SavedSheet }>(`/api/sheets/${id}`, {
      method: "PATCH", body: JSON.stringify({ document, expectedRevision: lastSaved.current?.revision }),
    });
    lastSaved.current = sheet;
  }, (state, message) => {
    setStatus(state);
    setDirty(state !== "Saved");
    setSaveError(message ?? "");
  }));

  useEffect(() => {
    let alive = true;
    void api<{ sheet: SavedSheet }>(`/api/sheets/${id}`)
      .then((data) => {
        if (!alive) return;
        setDoc(data.sheet.document);
        latest.current = data.sheet.document;
        lastSaved.current = data.sheet;
        rememberSheet({ id, name: data.sheet.document.name });
        setPermission(data.sheet.permission);
        setStatus("Saved");
      })
      .catch((reason: Error) => setError(reason.message));
    return () => {
      alive = false;
      latest.current = null;
    };
  }, [id]);

  function update(next: EstimateDocument) {
    if (permission === "view" || !latest.current) return;
    if (invalid.current.size) {
      const ids = new Set(next.items.map(item => item.id));
      for (const key of invalid.current.keys()) if (!ids.has(key)) invalid.current.delete(key);
    }
    // Also cover commitment and scheduling changes made from the Optimize tab.
    if (next.items !== latest.current.items) {
      const previous = latest.current.items;
      next = { ...next, items: next.items.map((item, i) => previous[i] === item ? item : describeCurrentLine(item)) };
    }
    setDoc(next);
    latest.current = next;
    saves.stage(next, !invalid.current.size);
  }

  async function afterSave(action: () => void) {
    if (quotes.pending) {
      setError("Pricing is still in progress. Wait for it to finish, then try again.");
      return;
    }
    if ((permission === "view" || await saves.flush()) && latest.current && !quotes.pending) action();
  }

  const cost = useMemo(() => (doc ? costSheet(doc) : null), [doc]);
  const finops = useFinops(doc ?? EMPTY_DOC, cost ?? EMPTY_COST);
  if (!doc || !cost) return <div className="page">{error || "Loading the what-if sheet…"}</div>;
  const sheet = doc;
  const readOnly = permission === "view";
  const needle = query.trim().toLowerCase();
  const filtered = doc.items
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => !needle || `${line.role} ${line.serviceName} ${line.spec} ${line.group} ${line.sku ?? ""}`.toLowerCase().includes(needle));
  const lineSorters: Sorters<{ line: EstimateDocument["items"][number]; index: number }> = {
    line: ({ line }) => line.role || line.serviceName,
    upfront: ({ index }) => cost.lines[index]?.upfront ?? 0,
    monthly: ({ index }) => cost.lines[index]?.monthly ?? 0,
    annual: ({ index }) => cost.lines[index]?.annual ?? 0,
  };
  const ordered = sortRows(filtered, lineSorters, lineSort);
  const linePages = pageCount(ordered.length, linePageSize);
  const currentLinePage = Math.min(linePage, linePages);
  const visible = ordered.slice((currentLinePage - 1) * linePageSize, currentLinePage * linePageSize);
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
  const groups = groupRows(visible, groupBy);

  function requestQuote(drafts: WorkDraft[], target?: BomLine) {
    setBusy(true);
    setError("");
    const request = api<QuoteResult>("/api/prices/quote", {
      method: "POST", body: JSON.stringify({ currency: sheet.currency, drafts }),
    });
    void quotes.resolve(sheet, target, request, () => latest.current, update, setError)
      .finally(() => setBusy(quotes.pending > 0));
  }

  const add = (drafts: WorkDraft[]) => {
    requestQuote(drafts.map(draft => ({ ...draft, region: draft.region || sheet.defaultRegion })));
  };

  const requoteLine = (line: BomLine, draftPatch: WorkDraft) => {
    requestQuote([{
      ...line.draft, kind: line.kind, region: line.region, sku: line.sku, role: line.role, group: line.group,
      notes: line.notes, model: line.model, riBilling: line.riBilling, hoursPerMonth: line.hoursPerMonth,
      quantity: line.quantity, ...draftPatch,
    }], line);
  };

  const patchLine = (id: string, patch: Partial<BomLine>) => {
    const current = latest.current;
    if (!current) return;
    const items = current.items.map(line => line.id === id ? { ...line, ...patch } : line);
    update({ ...current, items });
  };

  function changeNumber(line: BomLine, field: NumberField, value: string) {
    const number = value === "" ? NaN : Number(value);
    const errors = { ...invalid.current.get(line.id) };
    const valid = fieldRules(line, field).valid(number);
    if (valid) delete errors[field];
    else errors[field] = value;
    if (Object.keys(errors).length) invalid.current.set(line.id, errors);
    else invalid.current.delete(line.id);
    if (!valid) return patchLine(line.id, {});
    if (field === "hoursPerMonth") {
      patchLine(line.id, withRuntimeHours(line, number));
    } else if (["redis", "cassandra", "disk", "aks", "bandwidth"].includes(line.kind)) {
      patchLine(line.id, withLogicalQuantity(line, number));
    } else patchLine(line.id, { [field]: number });
  }

  const move = (from: number, to: number) => {
    if (from === to || readOnly || !Number.isInteger(from) || from < 0 || from >= sheet.items.length || to < 0) return;
    const items = [...sheet.items];
    const [row] = items.splice(from, 1);
    items.splice(to, 0, row);
    update({ ...sheet, items });
  };

  return (
    <div className="workspace">
      <section className="controls">
        <div className="sheet-head-row">
        <label className="field sheet-title">
          <span className="field-label">What-if sheet</span>
          <input className="name-input" value={doc.name} disabled={readOnly} onChange={(event) => update({ ...doc, name: event.target.value })} />
        </label>
        <div className="btn-row sheet-actions">
          {doc.architectureId && (
            <button type="button" className="btn primary" onClick={() => setView(view === "diagram" ? "bom" : "diagram")}>
              {view === "diagram" ? "View costs" : "View architecture"}
            </button>
          )}
          {!readOnly && (
            <button type="button" className="btn" onClick={() => setPreviewSheet(lastSaved.current)}
              disabled={!doc.items.length || busy || dirty}
              title={dirty ? "Wait for your edits to save first." : !doc.items.length ? "Add a service first." : "Preview new Azure retail prices before saving."}>
              Refresh Azure pricing
            </button>
          )}
          <button type="button" className="btn quiet" onClick={() => void afterSave(() => setShareOpen(true))}>Share</button>
          <MoreMenu
            items={[
              { label: "Clone…", onSelect: () => void afterSave(() => setCloneOpen(true)) },
              ...(readOnly ? [] : [{ label: "Email summary…", onSelect: () => void afterSave(() => setMailOpen(true)) }]),
              { label: "Print quote", onSelect: () => void afterSave(() => window.location.assign(`/s/${id}/quote`)) },
              { label: "Download CSV", onSelect: () => void afterSave(() => window.location.assign(`/api/sheets/${id}/csv`)) },
              { label: "Download JSON", onSelect: () => void afterSave(() => downloadJson(lastSaved.current!.document)) },
              { label: "Report missing field or price…", href: `/feedback?sheet=${encodeURIComponent(id)}&page=${encodeURIComponent(`/s/${id}`)}` },
              ...(permission === "owner"
                ? [{
                    label: "Delete sheet…",
                    danger: true,
                    onSelect: () => confirm({
                      title: "Delete what-if sheet",
                      item: doc.name,
                      detail: "The sheet, its lines, and its share links are removed. This cannot be undone.",
                      onConfirm: async () => {
                        await api(`/api/sheets/${encodeURIComponent(id)}`, { method: "DELETE" });
                        forgetSheet(id);
                        router.push("/sheets");
                      },
                    }),
                  }]
                : []),
            ]}
          />
          <span className="muted" role="status">{status}{readOnly ? " · view only" : ""}</span>
        </div>
        </div>
        {saveError && <p className="warn" role="alert">{saveError} <button className="text-btn" type="button"
          onClick={() => void saves.flush()}>Retry save</button></p>}
        {invalid.current.size > 0 && <p className="warn" role="alert">
          Check the quantities and hours for {doc.items.filter(item => invalid.current.has(item.id)).map(item => item.role).join(", ")}.
          Totals use the last valid values. Saving and exports are paused.
        </p>}
        {error ? <p className="warn" role="alert">{error}</p> : null}
      </section>

      <section>
        <FinopsTabs value={view} onChange={setView} recs={finops.recs.length} score={finops.readiness.score} />
        {view === "optimize" ? <OptimizePanel doc={doc} cost={cost} readOnly={readOnly} update={update} finops={finops} /> : null}
        {view === "forecast" ? <ForecastPanel doc={doc} cost={cost} readOnly={readOnly} update={update} finops={finops} /> : null}
        {view === "showback" ? <ShowbackPanel doc={doc} cost={cost} readOnly={readOnly} update={update} /> : null}
        {view === "readiness" ? <ReadinessPanel finops={finops} /> : null}
        {view === "diagram" ? (
          <>
            {doc.architectureId && <SheetArchitecture doc={doc} cost={cost} />}
            <CostDiagram doc={doc} cost={cost} />
          </>
        ) : null}
        {view === "bom" ? (<>
        <div className="bom-tools">
          {readOnly ? null : <button type="button" className="btn primary" onClick={() => setAdding(true)}>Add a service</button>}
          <input className="text-input bom-filter" aria-label="Filter this BOM" placeholder="Filter this BOM" value={query} onChange={(event) => { setQuery(event.target.value); setLinePage(1); }} />
          <select className="text-input bom-group" aria-label="Group lines by" value={groupBy} onChange={(event) => setGroupBy(event.target.value as typeof groupBy)}>
            <option value="none">No grouping</option>
            <option value="service">Group by service</option>
            <option value="tag">Group by tag</option>
          </select>
          <span className="muted num">{filtered.length} of {doc.items.length}</span>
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
                            onConfirm: () => {
                              const current = latest.current;
                              if (current) update({ ...current, items: current.items.filter(line => groupKey(line, mode) !== group.label) });
                            },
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
                  draggable={!needle && !lineSort && groupBy === "none" && !readOnly}
                  onOpen={() => setOpen(open === line.id ? null : line.id)}
                  onChange={(patch) => patchLine(line.id, patch)}
                  invalid={invalid.current.get(line.id)}
                  onNumber={(field, value) => changeNumber(line, field, value)}
                  onRequote={(patch) => requoteLine(line, patch)}
                  onDuplicate={() => update({ ...doc, items: [...doc.items.slice(0, index + 1), { ...line, id: crypto.randomUUID(), role: `${line.role} copy` }, ...doc.items.slice(index + 1)] })}
                  onDelete={() => confirm({
                    title: "Delete line",
                    item: line.role || line.serviceName || "This line",
                    detail: "It is removed from this what-if sheet. The sheet saves without it.",
                    onConfirm: () => {
                      const current = latest.current;
                      if (current) update({ ...current, items: current.items.filter(item => item.id !== line.id) });
                    },
                  })}
                  onDrop={(from) => move(from, index)}
                />
              ))}
            </div>
          ))}
          {doc.items.length === 0 ? <p className="pad muted">This sheet is empty. Use <b>Add a service</b> above, or start from a sample architecture on <Link href="/studio">New estimate</Link>.</p> : null}
        </div>
        {lineSort ? <p className="muted small bom-sort-note">Sorted for reading only; the sheet keeps its own line order. <button type="button" className="text-btn" onClick={() => setLineSort(null)}>Back to sheet order</button></p> : null}
        {ordered.length > PAGE_SIZES[0] ? (
          <nav className="pager" aria-label="Pages of lines">
            <span className="pager-count">{(currentLinePage - 1) * linePageSize + 1}–{Math.min(currentLinePage * linePageSize, ordered.length)} of {ordered.length} lines</span>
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
        </>) : null}
      </section>

      <aside className="rail">
        <div className="card pad">
          <div className="muted">{cost.unpricedCount ? "Incomplete monthly subtotal" : "Monthly, after discount and support"}</div>
          <div className="total num">{formatMoney(cost.monthly, doc.currency)}</div>
          {cost.savingsVsPaygPct != null && <div className={cost.savingsVsPaygPct < 0 ? "warn" : "good"}>
            {formatPercent(Math.abs(cost.savingsVsPaygPct))} {cost.savingsVsPaygPct < 0 ? "above" : "savings versus"} pay as you go before support
          </div>}
          <div className="stat-grid" style={{ marginTop: 12 }}>
            <div><span>Upfront</span><b className="num">{formatMoney(cost.upfront, doc.currency)}</b></div>
            <div><span>Annual recurring</span><b className="num">{formatMoney(cost.annual, doc.currency)}</b></div>
            <div><span>3-year total</span><b className="num">{formatMoney(cost.tco3y, doc.currency)}</b></div>
            <div><span>Support</span><b className="num">{cost.supportUnavailable ? "—" : formatMoney(cost.supportMonthly, doc.currency)}</b></div>
          </div>
          {cost.upfront > 0 && <p className="muted">Upfront payments are separate from recurring costs. The three-year total includes renewals.</p>}
          {doc.eaDiscountPct > 0 && <p className="muted">The {doc.eaDiscountPct}% discount applies to usage and commitments. {doc.items.some(isFabricAssumption) ? "Support and fixed Fabric budgets are excluded." : "Support is excluded."}</p>}
          {cost.supportUnavailable && <p className="warn">Support is excluded because the exchange rate is unavailable.</p>}
          {cost.unpricedCount ? <p className="warn">Incomplete total · {cost.unpricedCount} {cost.unpricedCount === 1 ? "line is" : "lines are"} unpriced and excluded.</p> : null}
        </div>
        <FinopsSummary doc={doc} finops={finops} onOpen={setView} />
        {cost.byFamily.length ? (
          <div className="card pad">
            <p className="muted">Monthly by service family, excluding support. Upfront costs are spread over each term.</p>
            <Donut slices={cost.byFamily.map((family) => ({ label: family.family, value: family.amortizedMonthly }))} />
            {cost.byFamily.slice(0, 6).map((family) => (
              <div className="family-row" key={family.family}>
                <span>{family.family}</span>
                <b className="num">{formatMoney(family.amortizedMonthly, doc.currency)}</b>
              </div>
            ))}
          </div>
        ) : null}
      </aside>

      <div className="mobile-total">
        <span>{cost.unpricedCount ? "Partial monthly total" : "Monthly"}</span>
        <b className="num">{formatMoney(cost.monthly, doc.currency)}</b>
      </div>

      <Dialog title="Add to this BOM" open={adding} onClose={() => setAdding(false)}>
        <AddPanel
          region={doc.defaultRegion}
          currency={doc.currency}
          busy={busy}
          onAdd={(drafts) => {
            void add(drafts);
            setAdding(false);
          }}
        />
      </Dialog>
      {dialog}
      <ShareDialog id={id} open={shareOpen} owner={permission === "owner"} onClose={() => setShareOpen(false)} />
      {mailOpen && <MailDialog id={id} onClose={() => setMailOpen(false)} />}
      {previewSheet ? (
        <SheetPriceDialog
          id={id}
          saved={previewSheet.document}
          revision={previewSheet.revision}
          onClose={() => setPreviewSheet(null)}
          onSaved={(sheet) => {
            latest.current = sheet.document;
            lastSaved.current = sheet;
            setDoc(sheet.document);
            setError("");
            setStatus("Refreshed prices saved");
            setPreviewSheet(null);
          }}
        />
      ) : null}
      <CloneDialog id={id} open={cloneOpen} name={doc.name} onClose={() => setCloneOpen(false)} onCloned={(next) => router.push(`/s/${next}`)} />
    </div>
  );
}

function BomRow({
  sheetId,
  index,
  line,
  cost,
  currency,
  sheetTerms,
  expanded,
  readOnly,
  draggable,
  onOpen,
  onChange,
  onDuplicate,
  onDelete,
  onDrop,
  onRequote,
  invalid,
  onNumber,
}: {
  invalid?: Partial<Record<NumberField, string>>;
  onNumber: (field: NumberField, value: string) => void;
  sheetId: string;
  index: number;
  line: BomLine;
  cost: { upfront: number; monthly: number; annual: number; savingsPct: number | null; unpriced: boolean; missingCompute?: boolean };
  currency: string;
  sheetTerms: { eaDiscountPct: number; devTest: boolean; hybridBenefit: boolean };
  expanded: boolean;
  readOnly: boolean;
  draggable: boolean;
  onOpen: () => void;
  onChange: (patch: Partial<BomLine>) => void;
  onRequote: (patch: WorkDraft) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDrop: (from: number) => void;
}) {
  const terms = reservable(line, sheetTerms.hybridBenefit);
  const numberInput = (field: NumberField) => {
    const rules = fieldRules(line, field);
    const value = field === "quantity" ? logicalQuantity(line) : line.hoursPerMonth;
    const error = invalid?.[field] !== undefined;
    const id = `line-${line.id}-${field}`;
    return <div className="field">
      <label className="field-label" htmlFor={id}>{rules.label}</label>
      <input id={id} className="text-input" type="number" required disabled={readOnly}
        step={rules.integer ? 1 : "any"} min={0} max={rules.max}
        value={invalid?.[field] ?? value} aria-invalid={error} aria-describedby={error ? id + "-error" : undefined}
        onChange={event => onNumber(field, event.target.value)} />
      {error && <span className="warn small" id={id + "-error"}>{rules.error}</span>}
      {!error && line.kind === "vm" && field === "quantity" && value === 0 &&
        <span className="small muted">Zero VMs. Separate disks and traffic can still incur charges.</span>}
    </div>;
  };
  return (
    <article
      className="bom-row"
      draggable={draggable}
      onDragStart={(event) => event.dataTransfer.setData("text/plain", String(index))}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => onDrop(Number(event.dataTransfer.getData("text/plain")))}
      data-line={line.id}
    >
      <button type="button" className="handle" aria-label="Drag to reorder" disabled={!draggable}>⋮⋮</button>
      <div>
        <header>
          <input className="role" aria-label={`Role for ${line.serviceName} · ${line.id.slice(0, 8)}`} disabled={readOnly} value={line.role} onChange={(event) => onChange({ role: event.target.value })} />
          <span className="pill">{line.serviceFamily}</span>
          {line.priceSource === "unpriced" || cost.unpriced ? <span className="pill warn">{cost.missingCompute ? "VM compute rate unavailable" : "Price unavailable"}</span> : null}
          {line.priceSource === "reference" ? <span className="pill warn">Reference rate</span> : null}
          {line.priceSource === "stale" ? <span className="pill warn" title="Azure prices could not be refreshed. Verify this rate before sharing.">Stale rate</span> : null}
          {terms ? <span className="pill" title={`Reservations published for this meter: ${terms}. Change the commitment under Edit.`}>Reservation available</span> : null}
        </header>
        <p className="spec">
          {line.spec} <Tip label={line.spec} />
        </p>
        <div className="row-actions">
          <button type="button" onClick={onOpen}>{expanded ? "Close" : "Edit"}</button>
          {line.sku ? <Link href={`/vm/${encodeURIComponent(line.sku)}`}>{line.sku}</Link> : null}
          <button type="button" disabled={readOnly} onClick={onDuplicate}>Duplicate</button>
          <button type="button" disabled={readOnly} onClick={onDelete}>Delete</button>
        </div>
        {expanded ? (
          <div className="expand">
            {(isHourly(line) || line.prices.standard?.unit === "day") && numberInput("hoursPerMonth")}
            {numberInput("quantity")}
            <Field label="Commitment">
              <select className="text-input" disabled={readOnly} value={line.model} onChange={(event) => onChange({ model: event.target.value as PricingModel })}>
                {MODELS.filter((model) => model === "payg" || model === line.model || lineSupportsModel(line, model, sheetTerms.hybridBenefit)).map((model) => <option key={model} value={model}>{MODEL_SHORT[model]}</option>)}
              </select>
            </Field>
            {line.model.startsWith("ri-") && <Field label="Reservation billing">
              <select className="text-input" disabled={readOnly} value={line.riBilling} onChange={event => onChange({ riBilling: event.target.value === "upfront" ? "upfront" : "monthly" })}>
                <option value="monthly">Monthly</option>
                <option value="upfront">Upfront</option>
              </select>
            </Field>}
            {line.kind === "vm" ? <SiteRecoveryFields line={line} readOnly={readOnly} onRequote={onRequote} /> : null}
            {line.kind === "vm" ? <VmGuide line={line} sheetTerms={sheetTerms} currency={currency} /> : null}
            <Field label="Group tag" hint="The workload this line belongs to. Budget & forecast plans migration waves by this tag."><input className="text-input" disabled={readOnly} value={line.group} onChange={(event) => onChange({ group: event.target.value })} /></Field>
            <Field label="Environment" hint="Drives scheduling and Dev/Test advice and the environment showback. Left blank, it is read from the group tag and name.">
              <select className="text-input" disabled={readOnly} value={line.environment ?? ""} onChange={(event) => onChange({ environment: (event.target.value || undefined) as Environment | undefined })}>
                <option value="">{guessLabel(line)}</option>
                {ENVIRONMENTS.map((env) => <option key={env} value={env}>{ENVIRONMENT_LABEL[env]}</option>)}
              </select>
            </Field>
            <Field label="Cost centre" hint="Use the value of your Azure costCenter tag so showback matches the invoice."><input className="text-input" disabled={readOnly} value={line.costCenter ?? ""} maxLength={80} onChange={(event) => onChange({ costCenter: event.target.value })} /></Field>
            <Field label="Owner" hint="The team or person accountable for this spend."><input className="text-input" disabled={readOnly} value={line.owner ?? ""} maxLength={120} onChange={(event) => onChange({ owner: event.target.value })} /></Field>
            {line.kind === "aks" ? <TeamSplitField line={line} readOnly={readOnly} onChange={(teamSplit) => onChange({ teamSplit })} /> : null}
            {line.prices?.ahb || line.components.some(part => part.followParent && part.prices.ahb) ? (
              <Field label="Hybrid Benefit" hint="Bring your own Windows Server or SQL Server licences with Software Assurance.">
                <select className="text-input" disabled={readOnly} value={line.hybridBenefit == null ? "" : line.hybridBenefit ? "on" : "off"} onChange={(event) => onChange({ hybridBenefit: event.target.value === "" ? null : event.target.value === "on" })}>
                  <option value="">Sheet default</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </Field>
            ) : null}
            <Field label="Notes"><textarea className="text-input" disabled={readOnly} value={line.notes} onChange={(event) => onChange({ notes: event.target.value })} /></Field>
            <p className="muted">{regionLabel(line.region)} · {line.pricedCurrency} · {line.priceSource}</p>
            <p className="muted line-feedback">
              Missing an option, or does a price look wrong?{" "}
              <Link href={`/feedback?${new URLSearchParams({ category: "wrong-price", sheet: sheetId, page: `/s/${sheetId}`, service: line.serviceName, sku: line.sku ?? "", region: line.region, summary: `${line.role || line.serviceName}: ` }).toString()}`}>Tell us</Link>
            </p>
          </div>
        ) : null}
        {line.components.length ? (
          <ul className="muted" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {line.components.map((component) => <li key={component.id}>{component.label}: {component.spec}</li>)}
          </ul>
        ) : null}
      </div>
      <Figure label="Upfront" value={cost.unpriced ? null : cost.upfront} currency={currency} />
      <Figure label="Monthly" value={cost.unpriced ? null : cost.monthly} currency={currency} extra={cost.savingsPct} />
      <Figure label="Annual" value={cost.unpriced ? null : cost.annual} currency={currency} />
    </article>
  );
}

function Figure({ label, value, currency, extra }: { label: string; value: number | null; currency: string; extra?: number | null }) {
  return (
    <div className="figure">
      <span>{label}</span>
      <b>{value == null ? "—" : <Money value={value} currency={currency} />}</b>
      {extra != null && extra > 0.004 ? <span className="good"><Percent value={extra} /></span> : null}
      {extra != null && extra < -0.004 ? <span className="warn"><Percent value={-extra} /> above PAYG</span> : null}
    </div>
  );
}

function guessLabel(line: BomLine): string {
  const guess = environmentOf({ ...line, environment: undefined });
  return guess.environment ? `Auto: ${ENVIRONMENT_LABEL[guess.environment]}` : "Not set";
}

const EMPTY_DOC: EstimateDocument = {
  version: 1, name: "", clientName: "", projectName: "", notes: "", currency: "USD", defaultRegion: "eastus",
  eaDiscountPct: 0, devTest: false, hybridBenefit: false, supportPlan: "basic", unitsPerUsd: 1, fxSource: "identity", items: [],
};
const EMPTY_COST = costSheet(EMPTY_DOC);

function groupKey(line: BomLine, groupBy: "service" | "tag"): string {
  return groupBy === "service" ? line.serviceFamily || "Other" : line.group || "Untagged";
}

function groupRows(rows: { line: BomLine; index: number }[], groupBy: "none" | "service" | "tag") {
  if (groupBy === "none") return [{ label: "", monthly: 0, rows }];
  const map = new Map<string, { line: BomLine; index: number }[]>();
  for (const row of rows) {
    const key = groupKey(row.line, groupBy);
    map.set(key, [...(map.get(key) ?? []), row]);
  }
  return [...map.entries()].map(([label, grouped]) => ({ label, monthly: 0, rows: grouped }));
}

function downloadJson(doc: EstimateDocument) {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${doc.name.replace(/[^\w.-]+/g, "-").slice(0, 60) || "pricing-sheet"}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function ShareDialog({ id, open, owner, onClose }: { id: string; open: boolean; owner: boolean; onClose: () => void }) {
  const { dateTime } = useDisplayFormat();
  const [username, setUsername] = useState("");
  const [permission, setPermission] = useState("view");
  const [shares, setShares] = useState<{ username: string; permission: string }[]>([]);
  const [links, setLinks] = useState<{ token: string; revoked: boolean; expired?: boolean; expiresAt?: string }[]>([]);
  const [message, setMessage] = useState("");
  const { confirm, dialog } = useConfirm();
  useEffect(() => {
    if (!open || !owner) return;
    void api<{ shares: { username: string; permission: string }[] }>(`/api/sheets/${id}/shares`).then((data) => setShares(data.shares));
    void api<{ links: { token: string; revoked: boolean; expired: boolean; expiresAt: string }[] }>(`/api/sheets/${id}/links`).then((data) => setLinks(data.links));
  }, [open, owner, id]);
  return (
    <Dialog title="Share this sheet" open={open} onClose={onClose}>
      {dialog}
      {owner ? (
        <form className="stack" onSubmit={(event) => {
          event.preventDefault();
          void api<{ shares: { username: string; permission: string }[] }>(`/api/sheets/${id}/shares`, { method: "POST", body: JSON.stringify({ username, permission }) })
            .then((data) => { setShares(data.shares); setUsername(""); setMessage("Shared."); })
            .catch((reason: Error) => setMessage(reason.message));
        }}>
          <Field label="Username"><input className="text-input" value={username} onChange={(event) => setUsername(event.target.value)} /></Field>
          <Field label="Access">
            <select className="text-input" value={permission} onChange={(event) => setPermission(event.target.value)}>
              <option value="view">View</option>
              <option value="edit">Edit</option>
            </select>
          </Field>
          <button className="btn primary" type="submit">Share with account</button>
        </form>
      ) : <p>Only the owner can invite people or create a public link.</p>}
      <ul>{shares.map((share) => <li key={share.username}>{share.username} · {share.permission} <button type="button" className="btn quiet" onClick={() => confirm({
        title: "Remove access",
        item: share.username,
        confirmLabel: "Remove",
        detail: "They can no longer open this sheet unless another share still includes them.",
        onConfirm: async () => {
          await api(`/api/sheets/${id}/shares/${encodeURIComponent(share.username)}`, { method: "DELETE" });
          setShares(shares.filter((item) => item.username !== share.username));
        },
      })}>Remove</button></li>)}</ul>
      <p className="muted">A read-only link works for 90 days. You can revoke it sooner.</p>
      <button type="button" className="btn quiet" disabled={!owner} onClick={() => void api<{ token: string; expiresAt: string }>(`/api/sheets/${id}/links`, { method: "POST" }).then((data) => setLinks([{ token: data.token, revoked: false, expired: false, expiresAt: data.expiresAt }, ...links]))}>Create read-only link</button>
      <ul>
        {links.filter((link) => !link.revoked && !link.expired).map((link) => (
          <li key={link.token}>
            <a href={`/shared/${link.token}`}>{`/shared/${link.token.slice(0, 8)}…`}</a>
            {link.expiresAt ? <span className="muted">Expires {dateTime(link.expiresAt)}</span> : null}
            <button type="button" className="btn quiet" onClick={() => confirm({
              title: "Revoke share link",
              item: `/shared/${link.token.slice(0, 8)}…`,
              confirmLabel: "Revoke",
              detail: "Anyone using this read-only link loses access immediately. The what-if sheet itself stays.",
              onConfirm: async () => {
                await api(`/api/sheets/${id}/links/${link.token}`, { method: "DELETE" });
                setLinks(links.map((item) => item.token === link.token ? { ...item, revoked: true } : item));
              },
            })}>Revoke</button>
          </li>
        ))}
      </ul>
      {message ? <p>{message}</p> : null}
    </Dialog>
  );
}

function CloneDialog({ id, open, name, onClose, onCloned }: { id: string; open: boolean; name: string; onClose: () => void; onCloned: (id: string) => void }) {
  const [model, setModel] = useState("");
  const [region, setRegion] = useState("");
  const [currency, setCurrency] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <Dialog title="Clone and reprice" open={open} onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        setPending(true);
        void api<{ sheet: { id: string } }>(`/api/sheets/${id}/clone`, {
          method: "POST",
          body: JSON.stringify({ name: `${name} copy`, model: model || undefined, region: region || undefined, currency: currency || undefined, riBilling: "monthly" }),
        }).then((data) => onCloned(data.sheet.id)).finally(() => setPending(false));
      }}>
        <Field label="Switch commitment" hint="Only lines that publish the chosen rate change. Usage meters stay as they are.">
          <select className="text-input" value={model} onChange={(event) => setModel(event.target.value)}>
            <option value="">Keep each line</option>
            {MODELS.map((item) => <option key={item} value={item}>{MODEL_SHORT[item]}</option>)}
          </select>
        </Field>
        <Field label="Move region">
          <select className="text-input" value={region} onChange={(event) => setRegion(event.target.value)}>
            <option value="">Keep regions</option>
            {REGIONS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>
        <Field label="Currency">
          <select className="text-input" value={currency} onChange={(event) => setCurrency(event.target.value)}>
            <option value="">Keep currency</option>
            {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
          </select>
        </Field>
        <button className="btn primary" disabled={pending}>{pending ? "Repricing…" : "Create the copy"}</button>
      </form>
    </Dialog>
  );
}

/** AKS: split the cluster's cost across teams or namespaces, one "name percent" per line. */
function TeamSplitField({ line, readOnly, onChange }: { line: BomLine; readOnly: boolean; onChange: (split: { team: string; pct: number }[] | undefined) => void }) {
  const toText = (split?: { team: string; pct: number }[]) => (split ?? []).map((part) => `${part.team} ${part.pct}`).join("\n");
  const [text, setText] = useState(toText(line.teamSplit));
  const parsed = text.split("\n").map((row) => row.trim().match(/^(.+?)[\s:=,]+(\d+(?:\.\d+)?)\s*%?$/)).filter((match): match is RegExpMatchArray => Boolean(match)).map((match) => ({ team: match[1].trim(), pct: Number(match[2]) }));
  const total = parsed.reduce((sum, part) => sum + part.pct, 0);
  return (
    <>
      <Field label="Split by team or namespace" hint="One team or namespace per line with its share, e.g. payments 40. Showback by Team / namespace splits this line's cost this way; anything left goes to the owner.">
        <textarea className="text-input" rows={3} disabled={readOnly} value={text} placeholder={"payments 40\nsearch 35"} onChange={(event) => setText(event.target.value)} onBlur={() => onChange(parsed.length ? parsed : undefined)} />
      </Field>
      {total > 100 ? <p className="warn small span-all">Shares add up to {total}%; only the first 100% is used.</p> : parsed.length ? <p className="muted small span-all">{total}% split{total < 100 ? `, ${100 - total}% to the owner` : ""}.</p> : null}
    </>
  );
}

/** Azure Site Recovery on a VM line: pick a target region and the data that changes each month. */
function SiteRecoveryFields({ line, readOnly, onRequote }: { line: BomLine; readOnly: boolean; onRequote: (patch: WorkDraft) => void }) {
  const current = (line.draft?.siteRecovery ?? null) as { targetRegion?: string; changeGb?: number } | null;
  const target = current?.targetRegion ?? "";
  const [changeGb, setChangeGb] = useState(String(current?.changeGb ?? 50));
  return (
    <>
      <Field label="Site Recovery" hint="Replicate these VMs to another region with Azure Site Recovery: a per-VM fee, replica disks there, and transfer of changed data. Failover compute is billed only during a failover or test.">
        <select className="text-input" disabled={readOnly} value={target} onChange={(event) => onRequote({ siteRecovery: event.target.value ? { targetRegion: event.target.value, changeGb: Number(changeGb) || 0 } : null })}>
          <option value="">Off</option>
          {REGIONS.filter((region) => region.id !== line.region).map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
        </select>
      </Field>
      {target ? (
        <Field label="Changed data per VM (GB / month)" hint="Replication sends the data that changes on each VM's disks to the target region.">
          <input className="text-input" type="number" min={0} disabled={readOnly} value={changeGb} onChange={(event) => setChangeGb(event.target.value)} onBlur={() => { if (Number(changeGb) !== current?.changeGb) onRequote({ siteRecovery: { targetRegion: target, changeGb: Number(changeGb) || 0 } }); }} />
        </Field>
      ) : null}
    </>
  );
}

/** For a VM line: how its cost is reached, and how to design for capacity (Microsoft Well-Architected). */
function VmGuide({ line, sheetTerms, currency }: { line: BomLine; sheetTerms: { eaDiscountPct: number; devTest: boolean; hybridBenefit: boolean }; currency: string }) {
  const { rate } = useDisplayFormat();
  const steps = costSteps(line, sheetTerms, (value) => rate(value, currency, value > 0 && value < 1 ? 4 : 2));
  const tips = capacityTips(line);
  return (
    <div className="vm-guide span-all">
      <details>
        <summary>How this cost is arrived at</summary>
        <ol>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
      </details>
      <details>
        <summary>Design for capacity ({tips.length} checks)</summary>
        <ul>
          {tips.map((tip) => (
            <li key={tip.title}><b>{tip.title}.</b> {tip.detail}{tip.href ? <> <a href={tip.href} target="_blank" rel="noopener noreferrer">Learn more</a></> : null}</li>
          ))}
        </ul>
        <p className="muted">From Microsoft&apos;s <a href={CAPACITY_GUIDE_URL} target="_blank" rel="noopener noreferrer">How to design for capacity resilience</a>. Need the cores? <Link href="/capacity">Request capacity</Link>.</p>
      </details>
    </div>
  );
}
