"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { forgetSheet, rememberSheet } from "@/lib/recent";
import { costSheet } from "@/lib/pricing/engine";
import type { BomLine, EstimateDocument } from "@/lib/pricing/types";
import type { WorkDraft } from "@/lib/azure/resolve";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { MoreMenu } from "./more-menu";
import { CostDiagram } from "./cost-diagram";
import { AddPanel } from "./configurators";
import { Dialog } from "./ui";
import { FinopsTabs, ForecastPanel, OptimizePanel, ReadinessPanel, ShowbackPanel, useFinops, type FinopsView } from "./finops-panels";
import { BomTable } from "./editor/bom-table";
import { SheetTotals } from "./editor/sheet-totals";
import { ShareDialog } from "./editor/share-dialog";
import { MailDialog } from "./editor/mail-dialog";
import { PriceCheckDialog } from "./editor/price-check-dialog";
import { CloneDialog } from "./editor/clone-dialog";

export function Editor({ id }: { id: string }) {
  const router = useRouter();
  const [doc, setDoc] = useState<EstimateDocument | null>(null);
  const [permission, setPermission] = useState("view");
  const [status, setStatus] = useState("Loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [priceCheckOpen, setPriceCheckOpen] = useState(false);
  const { confirm, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<FinopsView>("bom");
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
  if (!doc || !cost) return <div className="page">{error || "Loading the what-if sheet…"}</div>;
  const sheet = doc;
  const readOnly = permission === "view";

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
      setError(reason instanceof Error ? reason.message : "Pricing failed.");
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
      setError(reason instanceof Error ? reason.message : "Could not reprice that line.");
    } finally {
      setBusy(false);
    }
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
          <button type="button" className="btn quiet" onClick={() => setShareOpen(true)}>Share</button>
          <MoreMenu
            items={[
              { label: "Clone…", onSelect: () => setCloneOpen(true) },
              ...(readOnly ? [] : [{ label: "Check for price changes…", onSelect: () => setPriceCheckOpen(true) }]),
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
          <span className="muted">{status}{readOnly ? " · view only" : ""}</span>
        </div>
        </div>
      </section>

      <section>
        <FinopsTabs value={view} onChange={setView} recs={finops.recs.length} score={finops.readiness.score} />
        {view === "optimize" ? <OptimizePanel doc={doc} cost={cost} readOnly={readOnly} update={update} finops={finops} /> : null}
        {view === "forecast" ? <ForecastPanel doc={doc} cost={cost} readOnly={readOnly} update={update} finops={finops} /> : null}
        {view === "showback" ? <ShowbackPanel doc={doc} cost={cost} readOnly={readOnly} update={update} /> : null}
        {view === "readiness" ? <ReadinessPanel finops={finops} /> : null}
        {view === "diagram" ? <CostDiagram doc={doc} cost={cost} /> : null}
        <BomTable
          active={view === "bom"}
          id={id}
          doc={doc}
          cost={cost}
          readOnly={readOnly}
          error={error}
          onAdd={() => setAdding(true)}
          confirm={confirm}
          update={update}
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
      <MailDialog id={id} open={mailOpen} name={doc.name} onClose={() => setMailOpen(false)} />
      {priceCheckOpen ? (
        <PriceCheckDialog
          id={id}
          currency={doc.currency}
          onClose={() => setPriceCheckOpen(false)}
          onApply={(fresh) => {
            update({ ...doc, items: fresh.items, unitsPerUsd: fresh.unitsPerUsd, fxSource: fresh.fxSource }, "Applying current prices…");
            setPriceCheckOpen(false);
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
