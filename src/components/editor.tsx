"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { forgetSheet, rememberSheet } from "@/lib/recent";
import { costSheet, lineSupportsModel } from "@/lib/pricing/engine";
import { CURRENCIES, ENVIRONMENTS, ENVIRONMENT_LABEL, MODEL_SHORT, SUPPORT_LABEL, type BomLine, type Environment, type EstimateDocument, type PricingModel, type SupportPlan } from "@/lib/pricing/types";
import { formatMoney, formatPercent } from "@/lib/format";
import { regionLabel, REGIONS } from "@/lib/azure/regions";
import type { WorkDraft } from "@/lib/azure/resolve";
import { PAGE_SIZES, pageCount, sortRows, type SortState, type Sorters } from "./data-table";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { MoreMenu } from "./more-menu";
import { AddPanel } from "./configurators";
import { Donut } from "./charts";
import { Dialog, Field, Money, Percent, Tip } from "./ui";
import { SheetTeams } from "./sheet-teams";
import { useOrgTerms } from "@/lib/session-client";
import { TAG_LABEL } from "@/lib/org-terms";
import { CAPACITY_GUIDE_URL, capacityTips, costSteps } from "@/lib/vm-capacity";
import { environmentOf } from "@/lib/finops/plan";
import { AGREEMENT_LABEL, applyCustomerTerms, type Customer } from "@/lib/customer-terms";
import { FinopsSummary, FinopsTabs, ForecastPanel, OptimizePanel, ReadinessPanel, ShowbackPanel, useFinops, type FinopsView } from "./finops-panels";

/** Reservation terms a pay-as-you-go line could move to, for the "Reservation available" hint. */
function reservable(line: BomLine): string {
  if (line.model !== "payg") return "";
  const terms = (["ri-1m", "ri-1", "ri-3"] as const).filter((model) => lineSupportsModel(line, model));
  return terms.map((model) => MODEL_SHORT[model]).join(", ");
}

const MODELS: PricingModel[] = ["payg", "ri-1m", "ri-1", "ri-3", "sp-1", "sp-3", "spot", "low"];

export function Editor({ id }: { id: string }) {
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
  const { confirm, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<FinopsView>("bom");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const terms = useOrgTerms();
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const saveTimer = useRef<number | null>(null);
  const latest = useRef<EstimateDocument | null>(null);

  useEffect(() => {
    let alive = true;
    void api<{ sheet: { document: EstimateDocument; permission: string } }>(`/api/sheets/${id}`)
      .then((data) => {
        if (!alive) return;
        setDoc(data.sheet.document);
        latest.current = data.sheet.document;
        rememberSheet({ id, name: data.sheet.document.name });
        setPermission(data.sheet.permission);
        setStatus("Saved");
      })
      .catch((reason: Error) => setError(reason.message));
    void api<{ customers: Customer[] }>("/api/customers")
      .then((data) => { if (alive) setCustomers(data.customers); })
      .catch(() => { if (alive) setCustomers([]); });
    return () => {
      alive = false;
    };
  }, [id]);

  function update(next: EstimateDocument, repriceNote?: string) {
    setDoc(next);
    latest.current = next;
    if (permission === "view") return;
    setStatus(repriceNote || "Saving…");
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void api(`/api/sheets/${id}`, { method: "PATCH", body: JSON.stringify({ document: latest.current }) })
        .then(() => setStatus("Saved"))
        .catch((reason: Error) => {
          setStatus("Not saved");
          setError(reason.message);
        });
    }, 700);
  }

  const cost = useMemo(() => (doc ? costSheet(doc) : null), [doc]);
  const finops = useFinops(doc ?? EMPTY_DOC, cost ?? EMPTY_COST);
  if (!doc || !cost) return <div className="page">{error || "Loading the pricing sheet…"}</div>;
  const sheet = doc;
  const readOnly = permission === "view";
  const linked = doc.clientId ? customers?.find((customer) => customer.id === doc.clientId) : undefined;
  const chooseCustomer = (value: string) => {
    if (value === "__unlinked") return;
    const customer = customers?.find((item) => item.id === value) ?? null;
    if (!customer) {
      update({ ...applyCustomerTerms(sheet, null), clientName: "" });
      return;
    }
    const next = { ...applyCustomerTerms(sheet, customer), defaultRegion: customer.region };
    if (customer.currency !== sheet.currency) void reprice({ ...next, currency: customer.currency });
    else update(next);
  };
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

  const add = async (drafts: WorkDraft[]) => {
    setBusy(true);
    setError("");
    try {
      const quoted = await api<{ lines: BomLine[]; warnings: string[]; unitsPerUsd: number; fxSource: EstimateDocument["fxSource"] }>("/api/prices/quote", {
        method: "POST",
        body: JSON.stringify({ currency: sheet.currency, drafts: drafts.map((draft) => ({ ...draft, region: draft.region || sheet.defaultRegion })) }),
      });
      update({
        ...sheet,
        unitsPerUsd: quoted.unitsPerUsd || sheet.unitsPerUsd,
        fxSource: quoted.fxSource || sheet.fxSource,
        items: [...sheet.items, ...quoted.lines],
      });
      if (quoted.warnings?.length) setError(quoted.warnings[0]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Pricing failed");
    } finally {
      setBusy(false);
    }
  };

  /** Reprice one line from its draft with a change, keeping what the user set on the line. */
  const requoteLine = async (index: number, draftPatch: WorkDraft) => {
    const line = sheet.items[index];
    if (!line) return;
    setBusy(true);
    setError("");
    try {
      const quoted = await api<{ lines: BomLine[]; warnings?: string[] }>("/api/prices/quote", {
        method: "POST",
        body: JSON.stringify({
          currency: sheet.currency,
          drafts: [{ ...line.draft, role: line.role, group: line.group, notes: line.notes, model: line.model, riBilling: line.riBilling, hoursPerMonth: line.hoursPerMonth, quantity: line.quantity, ...draftPatch }],
        }),
      });
      const fresh = quoted.lines[0];
      if (!fresh) throw new Error(quoted.warnings?.[0] || "Pricing did not return the line");
      const items = sheet.items.map((item, i) => (i === index ? { ...item, ...fresh, id: item.id, role: item.role, group: item.group, notes: item.notes } : item));
      update({ ...sheet, items });
      if (quoted.warnings?.[0]) setError(quoted.warnings[0]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not reprice that line");
    } finally {
      setBusy(false);
    }
  };

  const patchLine = (index: number, patch: Partial<BomLine>) => {
    const items = sheet.items.map((line, i) => (i === index ? { ...line, ...patch } : line));
    update({ ...sheet, items });
  };

  const move = (from: number, to: number) => {
    if (from === to || readOnly || from < 0 || to < 0) return;
    const items = [...sheet.items];
    const [row] = items.splice(from, 1);
    items.splice(to, 0, row);
    update({ ...sheet, items });
  };

  const reprice = async (patch: Partial<EstimateDocument>) => {
    const next = { ...sheet, ...patch };
    if (!sheet.items.length) {
      update(next);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const drafts = sheet.items.map((line) => ({
        ...line.draft,
        role: line.role,
        group: line.group,
        notes: line.notes,
        model: line.model,
        riBilling: line.riBilling,
        hoursPerMonth: line.hoursPerMonth,
        quantity: line.quantity,
      }));
      const lines: BomLine[] = [];
      const warnings: string[] = [];
      let unitsPerUsd = next.unitsPerUsd;
      let fxSource = next.fxSource;
      for (let offset = 0; offset < drafts.length; offset += 40) {
        const chunk = drafts.slice(offset, offset + 40);
        const quoted = await api<{ lines: BomLine[]; warnings?: string[]; unitsPerUsd: number; fxSource: EstimateDocument["fxSource"] }>("/api/prices/quote", {
          method: "POST",
          body: JSON.stringify({ currency: next.currency, drafts: chunk }),
        });
        if (quoted.lines.length !== chunk.length) throw new Error(quoted.warnings?.[0] || "Pricing did not return every line");
        lines.push(...quoted.lines);
        warnings.push(...(quoted.warnings ?? []));
        unitsPerUsd = quoted.unitsPerUsd || unitsPerUsd;
        fxSource = quoted.fxSource || fxSource;
      }
      update({
        ...next,
        unitsPerUsd,
        fxSource,
        items: lines.map((line, index) => ({
          ...line,
          id: sheet.items[index]?.id ?? line.id,
          role: sheet.items[index]?.role || line.role,
          group: sheet.items[index]?.group || line.group,
          notes: sheet.items[index]?.notes || line.notes,
        })),
      });
      if (warnings[0]) setError(warnings[0]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not reprice in that currency");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="workspace">
      <section className="controls">
        <div className="sheet-head-row">
        <label className="field sheet-title">
          <span className="field-label">Pricing sheet</span>
          <input className="name-input" value={doc.name} disabled={readOnly} onChange={(event) => update({ ...doc, name: event.target.value })} />
        </label>
        <div className="btn-row sheet-actions">
          <button type="button" className="btn quiet" onClick={() => setShareOpen(true)}>Share</button>
          <MoreMenu
            items={[
              { label: "Clone…", onSelect: () => setCloneOpen(true) },
              ...(readOnly ? [] : [{ label: "Email summary…", onSelect: () => setMailOpen(true) }]),
              { label: "Print quote", href: `/s/${id}/quote` },
              { label: "Download CSV", href: `/api/sheets/${id}/csv` },
              { label: "Download JSON", onSelect: () => downloadJson(doc) },
              { label: "Report missing field or price…", href: `/feedback?sheet=${encodeURIComponent(id)}&page=${encodeURIComponent(`/s/${id}`)}` },
              ...(permission === "owner"
                ? [{
                    label: "Delete sheet…",
                    danger: true,
                    onSelect: () => confirm({
                      title: "Delete pricing sheet",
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
          <span className="muted">{status}{readOnly ? " · view only" : ""}</span>
        </div>
        </div>
        <p className="sheet-summary">
          <span>{[doc.clientName || `No ${terms.recordLower}`, ...terms.tags.map((key) => doc[key]), doc.projectName].filter(Boolean).join(" · ")}</span>
          <span className="muted">{doc.currency} · {regionLabel(doc.defaultRegion)}{doc.eaDiscountPct ? ` · ${doc.eaDiscountPct}% agreement discount` : ""} · {SUPPORT_LABEL[doc.supportPlan]} support{doc.devTest ? " · Dev/Test" : ""}</span>
          <button type="button" className="text-btn" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((open) => !open)}>{detailsOpen ? "Hide details" : readOnly ? "Details" : "Edit details"}</button>
        </p>
        {detailsOpen ? (<>
        <div className="sheet-fields">
        <Field label={terms.record} hint={`${terms.records} and their agreement terms are set up once on the ${terms.records} page. The sheet takes its name, discount, support plan and Dev/Test eligibility from there.`}>
          <select className="text-input" disabled={readOnly || busy || customers === null} value={doc.clientId ?? (doc.clientName ? "__unlinked" : "")} onChange={(event) => chooseCustomer(event.target.value)}>
            <option value="">No {terms.recordLower}</option>
            {!doc.clientId && doc.clientName ? <option value="__unlinked">{doc.clientName} (not in {terms.records})</option> : null}
            {(customers ?? []).filter((customer) => customer.status === "active" || customer.id === doc.clientId).map((customer) => (
              <option key={customer.id} value={customer.id}>{customer.name}{customer.status === "archived" ? " (archived)" : ""}</option>
            ))}
          </select>
        </Field>
        {terms.tags.map((key) => (
          <Field key={key} label={TAG_LABEL[key]}><input className="text-input" maxLength={80} disabled={readOnly} value={doc[key] ?? ""} onChange={(event) => update({ ...doc, [key]: event.target.value })} placeholder="Optional" /></Field>
        ))}
        <Field label="Project"><input className="text-input" disabled={readOnly} value={doc.projectName} onChange={(event) => update({ ...doc, projectName: event.target.value })} /></Field>
        <Field label="Currency" hint="USD is Microsoft’s authoritative retail currency. Other currencies are estimated from a live USD comparison. Changing currency reprices the sheet.">
          <select className="text-input" disabled={readOnly || busy} value={doc.currency} onChange={(event) => void reprice({ currency: event.target.value as EstimateDocument["currency"] })}>
            {CURRENCIES.map((code) => <option key={code}>{code}</option>)}
          </select>
        </Field>
        <Field label="Default region">
          <select className="text-input" disabled={readOnly} value={doc.defaultRegion} onChange={(event) => update({ ...doc, defaultRegion: event.target.value })}>
            {REGIONS.map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
          </select>
        </Field>
        <Field label="EA / MCA %" hint="Applied to Azure usage, reservations, and savings plans. It does not discount support.">
          <input className="text-input" type="number" min={0} max={50} disabled={readOnly || Boolean(linked)} title={linked ? `Set by ${linked.name}: ${AGREEMENT_LABEL[linked.agreement]}` : undefined} value={doc.eaDiscountPct} onChange={(event) => update({ ...doc, eaDiscountPct: Number(event.target.value) })} />
        </Field>
        <Field label="Support" hint="Published entry fees, converted with the sheet currency. Enterprise agreements sometimes differ.">
          <select className="text-input" disabled={readOnly || Boolean(linked)} title={linked ? `Set by ${linked.name}` : undefined} value={doc.supportPlan} onChange={(event) => update({ ...doc, supportPlan: event.target.value as SupportPlan })}>
            {Object.entries(SUPPORT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        <label className="field devtest-field"><span className="field-label">Dev/Test <Tip label="Removes Windows and SQL license once, the same way Hybrid Benefit does. The two do not stack." /></span><input type="checkbox" disabled={readOnly || (Boolean(linked) && !linked?.devTestEligible)} title={linked && !linked.devTestEligible ? `${linked.name} is not eligible for Dev/Test pricing` : undefined} checked={doc.devTest} onChange={(event) => update({ ...doc, devTest: event.target.checked })} /></label>
        </div>
        <SheetTeams sheetId={id} canAttach={permission === "owner"} />
        </>) : null}
      </section>

      <section>
        <FinopsTabs value={view} onChange={setView} recs={finops.recs.length} score={finops.readiness.score} />
        {view === "optimize" ? <OptimizePanel doc={doc} cost={cost} readOnly={readOnly} update={update} finops={finops} /> : null}
        {view === "forecast" ? <ForecastPanel doc={doc} cost={cost} readOnly={readOnly} update={update} finops={finops} /> : null}
        {view === "showback" ? <ShowbackPanel doc={doc} cost={cost} readOnly={readOnly} update={update} /> : null}
        {view === "readiness" ? <ReadinessPanel finops={finops} /> : null}
        {view === "bom" ? (<>
        <div className="bom-tools">
          {readOnly ? null : <button type="button" className="btn primary" onClick={() => setAdding(true)}>Add a service</button>}
          <input className="text-input bom-filter" placeholder="Filter this BOM" value={query} onChange={(event) => { setQuery(event.target.value); setLinePage(1); }} />
          <select className="text-input bom-group" value={groupBy} onChange={(event) => setGroupBy(event.target.value as typeof groupBy)}>
            <option value="none">No grouping</option>
            <option value="service">Group by service</option>
            <option value="tag">Group by tag</option>
          </select>
          <span className="muted num">{filtered.length} of {doc.items.length}</span>
        </div>
        {error ? <p className="warn">{error}</p> : null}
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
                            detail: `All ${count} line ${count === 1 ? "item" : "items"} in this group are removed from the pricing sheet.`,
                            onConfirm: () => update({ ...doc, items: doc.items.filter((line) => groupKey(line, mode) !== group.label) }),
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
                  onChange={(patch) => patchLine(index, patch)}
                  onRequote={(patch) => void requoteLine(index, patch)}
                  onDuplicate={() => update({ ...doc, items: [...doc.items.slice(0, index + 1), { ...line, id: crypto.randomUUID(), role: `${line.role} copy` }, ...doc.items.slice(index + 1)] })}
                  onDelete={() => confirm({
                    title: "Delete line",
                    item: line.role || line.serviceName || "This line",
                    detail: "It is removed from this pricing sheet. The sheet saves without it.",
                    onConfirm: () => update({ ...doc, items: doc.items.filter((_, i) => i !== index) }),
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
          <div className="muted">Monthly, after discount and support</div>
          <div className="total num">{formatMoney(cost.monthly, doc.currency)}</div>
          {cost.savingsVsPaygPct != null ? <div className="good">Saves {formatPercent(cost.savingsVsPaygPct)} versus pay as you go</div> : null}
          <div className="stat-grid" style={{ marginTop: 12 }}>
            <div><span>Upfront</span><b className="num">{formatMoney(cost.upfront, doc.currency)}</b></div>
            <div><span>Annual</span><b className="num">{formatMoney(cost.annual, doc.currency)}</b></div>
            <div><span>3-year total</span><b className="num">{formatMoney(cost.tco3y, doc.currency)}</b></div>
            <div><span>Support</span><b className="num">{formatMoney(cost.supportMonthly, doc.currency)}</b></div>
          </div>
          {doc.fxSource === "unavailable" && doc.currency !== "USD" ? <p className="warn">Currency conversion is unavailable, so support is shown as if it were USD.</p> : null}
          {cost.unpricedCount ? <p className="warn">{cost.unpricedCount} lines are unpriced and are not treated as free.</p> : null}
        </div>
        <FinopsSummary doc={doc} finops={finops} onOpen={setView} />
        {cost.byFamily.length ? (
          <div className="card pad">
            <Donut slices={cost.byFamily.map((family) => ({ label: family.family, value: family.monthly + family.upfront / 12 }))} />
            {cost.byFamily.slice(0, 6).map((family) => (
              <div className="family-row" key={family.family}>
                <span>{family.family}</span>
                <b className="num">{formatMoney(family.monthly, doc.currency)}</b>
              </div>
            ))}
          </div>
        ) : null}
      </aside>

      <div className="mobile-total">
        <span>Monthly</span>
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
      <MailDialog id={id} open={mailOpen} name={doc.name} onClose={() => setMailOpen(false)} />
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
}: {
  sheetId: string;
  index: number;
  line: BomLine;
  cost: { upfront: number; monthly: number; annual: number; savingsPct: number | null; unpriced: boolean };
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
          <input className="role" disabled={readOnly} value={line.role} onChange={(event) => onChange({ role: event.target.value })} />
          <span className="pill">{line.serviceFamily}</span>
          {line.priceSource === "unpriced" || cost.unpriced ? <span className="pill warn">Price unavailable</span> : null}
          {line.priceSource === "reference" ? <span className="pill warn">Reference rate</span> : null}
          {reservable(line) ? <span className="pill" title={`Reservations published for this meter: ${reservable(line)}. Change the commitment under Edit.`}>Reservation available</span> : null}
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
            <Field label="Hours / month"><input className="text-input" type="number" disabled={readOnly} value={line.hoursPerMonth} onChange={(event) => onChange({ hoursPerMonth: Number(event.target.value) })} /></Field>
            <Field label="Quantity"><input className="text-input" type="number" disabled={readOnly} value={line.quantity} onChange={(event) => onChange({ quantity: Number(event.target.value) })} /></Field>
            <Field label="Commitment">
              <select className="text-input" disabled={readOnly} value={line.model} onChange={(event) => onChange({ model: event.target.value as PricingModel })}>
                {MODELS.filter((model) => model === "payg" || model === line.model || lineSupportsModel(line, model)).map((model) => <option key={model} value={model}>{MODEL_SHORT[model]}</option>)}
              </select>
            </Field>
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
            {line.prices?.ahb ? (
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
            {link.expiresAt ? <span className="muted">Expires {new Date(link.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</span> : null}
            <button type="button" className="btn quiet" onClick={() => confirm({
              title: "Revoke share link",
              item: `/shared/${link.token.slice(0, 8)}…`,
              confirmLabel: "Revoke",
              detail: "Anyone using this read-only link loses access immediately. The pricing sheet itself stays.",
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

function MailDialog({ id, open, name, onClose }: { id: string; open: boolean; name: string; onClose: () => void }) {
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<{ text: string; smtpConfigured: boolean; sent?: boolean; shareUrl?: string } | null>(null);
  return (
    <Dialog title="Email this estimate" open={open} onClose={onClose}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        void api<{ text: string; smtpConfigured: boolean; sent?: boolean; shareUrl?: string }>(`/api/sheets/${id}/email`, { method: "POST", body: JSON.stringify({ to, note, subject: name }) })
          .then(setResult)
          .catch((reason: Error) => setResult({ text: reason.message, smtpConfigured: false }));
      }}>
        <Field label="To"><input className="text-input" value={to} onChange={(event) => setTo(event.target.value)} placeholder="name@company.com" /></Field>
        <Field label="Note"><textarea className="text-input" value={note} onChange={(event) => setNote(event.target.value)} /></Field>
        <button className="btn primary" type="submit">Prepare email</button>
      </form>
      {result ? (
        <div className="stack" style={{ marginTop: 12 }}>
          <p>{result.smtpConfigured ? "A server mailbox is configured, so this can send directly." : "No mailbox is configured. Use your own mail app or copy the summary."}</p>
          <textarea className="text-input" readOnly value={result.text} />
          <div className="btn-row">
            <a className="btn quiet" href={`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(name)}&body=${encodeURIComponent(result.text)}`}>Open mail app</a>
            <button type="button" className="btn quiet" onClick={() => void navigator.clipboard.writeText(result.text)}>Copy summary</button>
          </div>
          {result.shareUrl ? <a href={result.shareUrl}>Read-only quote link</a> : null}
        </div>
      ) : null}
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
  const steps = costSteps(line, sheetTerms, (value) => formatMoney(value, currency, value > 0 && value < 1 ? 4 : 2));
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
