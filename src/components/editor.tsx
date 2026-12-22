"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { forgetSheet, rememberSheet } from "@/lib/recent";
import { costSheet } from "@/lib/pricing/engine";
import type { BomLine, EstimateDocument } from "@/lib/pricing/types";
import { describeCurrentLine } from "@/lib/describe";
import { fieldRules, type NumberField } from "@/lib/pricing/line-input";
import { withLogicalQuantity, withRuntimeHours } from "@/lib/pricing/workload";
import { SheetQuotes, SheetSaves } from "./editor-state";
import type { QuoteResult, WorkDraft } from "@/lib/azure/resolve";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { MoreMenu } from "./more-menu";
import { SheetArchitecture } from "./architecture-catalog";
import { QuoteArchitecture } from "./quote-architecture";
import { CalculatorHandoff } from "./calculator-handoff";
import { DiagramOptions } from "./diagram-options";
import { AddPanel } from "./configurators";
import { Dialog } from "./ui";
import { FinopsTabs, ForecastPanel, OptimizePanel, ReadinessPanel, ShowbackPanel, useFinops, type FinopsView } from "./finops-panels";
import { BomTable } from "./editor/bom-table";
import { SheetTotals } from "./editor/sheet-totals";
import { ShareDialog } from "./editor/share-dialog";
import { MailDialog } from "./sheet-mail-dialog";
import { SheetPriceDialog, type SavedSheet } from "./sheet-price-dialog";
import { CloneDialog } from "./editor/clone-dialog";

export function Editor({ id, initialView = "bom" }: { id: string; initialView?:FinopsView }) {
  return <SheetEditor key={id} id={id} initialView={initialView} />;
}

function SheetEditor({ id, initialView }: { id: string; initialView:FinopsView }) {
  const router = useRouter();
  const [doc, setDoc] = useState<EstimateDocument | null>(null);
  const [permission, setPermission] = useState("view");
  const [status, setStatus] = useState("Loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [previewSheet, setPreviewSheet] = useState<SavedSheet | null>(null);
  const { confirm, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<FinopsView>(initialView);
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
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!saves.hasChanges) return;
      event.preventDefault();
      event.returnValue = true;
    };
    // Next links do not fire beforeunload. Save first, then let the original
    // link handle routing, menu state and focus in its usual way.
    let destination: HTMLAnchorElement | null = null;
    const follow = (event: MouseEvent) => {
      if (!saves.hasChanges || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") ||
          (link.target && link.target !== "_self") || link.origin !== location.origin ||
          (link.pathname === location.pathname && link.search === location.search)) return;
      event.preventDefault();
      event.stopPropagation();
      destination = link;
      const href = link.href;
      void saves.flush().then(saved => {
        if (destination !== link || !link.isConnected || link.href !== href || !latest.current) return;
        destination = null;
        if (!saved) {
          if (!window.confirm("Leave without saving your changes to this sheet? Choose Cancel to keep editing.")) return;
          saves.discard();
        }
        link.click();
      });
    };
    const retry = () => { void saves.flush(); };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") retry();
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", follow, true);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", follow, true);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [dirty, saves]);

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
  if (!doc || !cost) return <div className="page">{error || "Loading the quote…"}</div>;
  const sheet = doc;
  const readOnly = permission === "view";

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

  // A quote can finish while a confirmation dialog is open. Always edit the latest lines.
  function updateItems(edit: (items: BomLine[]) => BomLine[]) {
    const current = latest.current;
    if (current) update({ ...current, items: edit(current.items) });
  }

  const patchLine = (id: string, patch: Partial<BomLine>) => {
    updateItems(items => items.map(line => line.id === id ? { ...line, ...patch } : line));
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

  return (
    <div className="workspace">
      <section className="controls">
        <div className="sheet-head-row">
        <label className="field sheet-title">
          <span className="field-label">Saved quote</span>
          <input className="name-input" placeholder="e.g. Toronto application · production" value={doc.name} disabled={readOnly} onChange={(event) => update({ ...doc, name: event.target.value })} />
        </label>
        <div className="btn-row sheet-actions">
          {!readOnly && (
            <button type="button" className="btn primary" onClick={() => void saves.flush()}
              disabled={!dirty || status === "Saving…" || !!invalid.current.size || busy}
              title="Edits save automatically. Save now to write the latest changes immediately.">
              {saveError ? "Retry save" : "Save now"}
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
                      title: "Delete quote",
                      item: doc.name,
                      detail: "The sheet, its lines, and its share links are removed. This cannot be undone.",
                      onConfirm: async () => {
                        await api(`/api/sheets/${encodeURIComponent(id)}`, { method: "DELETE" });
                        saves.discard();
                        forgetSheet(id);
                        router.push("/overview");
                      },
                    }),
                  }]
                : []),
            ]}
          />
          <span className="muted" role="status">{status}{readOnly ? " · view only" : ""}</span>
        </div>
        </div>
        {saveError && <p className="warn" role="alert">{saveError} Your edits are still here. Retry save before leaving.</p>}
        {invalid.current.size > 0 && <p className="warn" role="alert">
          Check the quantities and hours for {doc.items.filter(item => invalid.current.has(item.id)).map(item => item.role).join(", ")}.
          Totals use the last valid values. Saving and exports are paused.
        </p>}
        {error ? <p className="warn" role="alert">{error}</p> : null}
      </section>

      <section>
        <FinopsTabs value={view} onChange={setView} recs={finops.recs.length} score={finops.readiness.score} />
        {view === "bom" && <p className="muted">Preliminary estimate · Review each service below, then use the <button type="button" className="text-btn" onClick={()=>setView("checklist")}>SKU checklist for Azure Pricing Calculator</button> to confirm pricing.</p>}
        {view === "checklist" && <CalculatorHandoff doc={doc} cost={cost} invalid={invalid.current.size>0 || busy} onDiagram={()=>setView("diagram")} />}
        {view === "optimize" ? <OptimizePanel doc={doc} cost={cost} readOnly={readOnly} update={update} finops={finops} /> : null}
        {view === "forecast" ? <ForecastPanel doc={doc} cost={cost} readOnly={readOnly} update={update} finops={finops} /> : null}
        {view === "showback" ? <ShowbackPanel doc={doc} cost={cost} readOnly={readOnly} update={update} /> : null}
        {view === "readiness" ? <ReadinessPanel finops={finops} /> : null}
        {view === "diagram" ? (
          <>
            <QuoteArchitecture doc={doc} cost={cost} />
            {!readOnly && <DiagramOptions doc={doc} busy={busy || invalid.current.size>0} add={add} open={()=>setAdding(true)} />}
            {doc.architectureId && <details open>
              <summary>Reference architecture and traffic flow</summary>
              <p>The reference design shows the original service paths. The diagram above reflects the lines in this estimate.</p>
              <SheetArchitecture doc={doc} cost={cost} />
            </details>}
          </>
        ) : null}
        <BomTable
          active={view === "bom"}
          id={id}
          doc={doc}
          cost={cost}
          readOnly={readOnly}
          onAdd={() => setAdding(true)}
          confirm={confirm}
          updateItems={updateItems}
          patchLine={patchLine}
          invalid={invalid.current}
          changeNumber={changeNumber}
          requoteLine={requoteLine}
        />
      </section>

      <SheetTotals doc={doc} cost={cost} finops={finops} onOpen={setView} />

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

const EMPTY_DOC: EstimateDocument = {
  version: 1, name: "", clientName: "", projectName: "", notes: "", currency: "USD", defaultRegion: "eastus",
  eaDiscountPct: 0, devTest: false, hybridBenefit: false, supportPlan: "basic", unitsPerUsd: 1, fxSource: "identity", items: [],
};
const EMPTY_COST = costSheet(EMPTY_DOC);

function downloadJson(doc: EstimateDocument) {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${doc.name.replace(/[^\w.-]+/g, "-").slice(0, 60) || "pricing-sheet"}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
