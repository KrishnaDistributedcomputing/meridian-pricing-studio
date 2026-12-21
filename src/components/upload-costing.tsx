"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { validateCostingUrl } from "@/lib/estimates/url-validator";
import { columnMapPayload, LineMapper, type LineMapping } from "./line-mapper";
import { Dialog, Field } from "./ui";
import { NO_TAGS, TagFields, type TagValues } from "./tag-fields";
import { useOrgTerms } from "@/lib/session-client";

type Saved = { id: string; name: string; extra?: number };

export function UploadCostingButton({
  emphasis = "primary",
  onSaved,
}: {
  emphasis?: "primary" | "quiet";
  onSaved?: (saved: Saved) => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [environment, setEnvironment] = useState("");
  const [tags, setTags] = useState<TagValues>(NO_TAGS);
  const terms = useOrgTerms();
  const [notes, setNotes] = useState("");
  const [negotiated, setNegotiated] = useState(false);
  const [hot, setHot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [lineMap, setLineMap] = useState<LineMapping | null>(null);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});

  const urlCheck = url.trim() ? validateCostingUrl(url) : null;

  function reset() {
    setName("");
    setNameEdited(false);
    setFile(null);
    setUrl("");
    setEnvironment("");
    setTags(NO_TAGS);
    setNotes("");
    setNegotiated(false);
    setError("");
    setSaved(null);
    setBusy(false);
    setLineMap(null);
    setColumnMap({});
  }

  function close() {
    if (busy) return;
    setOpen(false);
    reset();
  }

  function choose(next?: File) {
    if (!next) return;
    setFile(next);
    setError("");
    if (!nameEdited) setName(next.name.replace(/\.(xlsx|xls|csv|json)$/i, ""));
  }

  async function submit() {
    if (!file) {
      setError("Choose a calculator export file.");
      return;
    }
    if (urlCheck && !urlCheck.ok) {
      setError(urlCheck.error);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const mapped = lineMap ? columnMapPayload(lineMap, columnMap) : "";
      if (mapped && !columnMap.monthly) {
        setError("Choose the monthly cost column.");
        setBusy(false);
        return;
      }
      const previewBody = new FormData();
      previewBody.set("file", file);
      if (url.trim()) previewBody.set("costingUrl", url.trim());
      if (mapped) previewBody.set("columnMap", mapped);
      const previewResponse = await fetch("/api/estimates/preview", { method: "POST", body: previewBody });
      const preview = await previewResponse.json();
      if (preview.code === "mapping" && preview.mode === "lines") {
        const suggested = (preview.suggested ?? {}) as Record<string, number>;
        setLineMap({
          columns: preview.columns ?? [],
          sample: preview.sample ?? [],
          sheets: preview.sheets ?? [],
          sheet: preview.sheet ?? "",
          headerRow: preview.headerRow ?? 1,
        });
        setColumnMap(Object.fromEntries(Object.entries(suggested).map(([key, index]) => [key, String(index)])));
        setError("Map the columns below, then save.");
        setBusy(false);
        return;
      }
      if (preview.kind === "bulk" && preview.ok) {
        const rows = (preview.rows as { rowNumber: number; status: string; fields: Record<string, string> }[]).map((row) => ({
          rowNumber: row.rowNumber,
          selected: row.status === "valid",
          fields: { ...row.fields, ...(url.trim() && !row.fields.CostingURL ? { CostingURL: url.trim() } : {}) },
        }));
        const bulkResponse = await fetch("/api/estimates/bulk", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ importId: preview.importId, rows, negotiated }),
        });
        const bulk = await bulkResponse.json();
        if (!bulkResponse.ok) throw new Error(bulk.error || "Those rows were not saved.");
        const ids = (bulk.saved as string[]) ?? [];
        if (!ids.length) throw new Error("No valid rows were saved.");
        const result = { id: ids[0], name: name.trim() || file.name, extra: ids.length - 1 };
        setSaved(result);
        onSaved?.(result);
        if (!onSaved) router.push(`/estimates/${ids[0]}`);
        return;
      }
      if (!preview.ok && preview.code !== "url") throw new Error(preview.error || "That file could not be read.");
      if (!preview.ok) throw new Error(preview.error || "Check the Azure costing link.");
      const body = new FormData();
      body.set("file", file);
      if (mapped) body.set("columnMap", mapped);
      if (url.trim()) body.set("costingUrl", url.trim());
      if (name.trim()) body.set("name", name.trim());
      if (environment.trim()) body.set("environment", environment.trim());
      for (const [key, tag] of Object.entries(tags)) if (tag.trim()) body.set(key, tag.trim());
      if (notes.trim()) body.set("notes", notes.trim());
      body.set("negotiated", negotiated ? "true" : "false");
      const response = await fetch("/api/estimates", { method: "POST", body });
      const data = await response.json();
      if (data.code === "mapping") throw new Error(data.error || "Map the columns, then save.");
      if (!response.ok || !data.id) throw new Error(data.error || "The calculator export was not saved.");
      const result = { id: String(data.id), name: name.trim() || file.name };
      setSaved(result);
      onSaved?.(result);
      if (!onSaved) router.push(`/estimates/${data.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The calculator export was not saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className={`btn ${emphasis}`} type="button" onClick={() => { reset(); setOpen(true); }}>
        Upload calculator export
      </button>
      <Dialog title="Upload a calculator export" open={open} onClose={close}>
        <div aria-labelledby={titleId}>
          {saved ? (
            <div className="stack">
              <p className="good">Saved {saved.name}.</p>
              <p><Link href={`/estimates/${saved.id}`}>Open estimate</Link>{saved.extra ? ` and ${saved.extra} more in Calculator estimates.` : null}</p>
              <button className="btn quiet" type="button" onClick={close}>Close</button>
            </div>
          ) : (
            <div className="stack">
              <Field label="Title / name">
                <input className="text-input" value={name} onChange={(event) => { setNameEdited(true); setName(event.target.value); }} placeholder="Uses the file name when blank" />
              </Field>
              <div
                className={`drop-zone${hot ? " is-hot" : ""}`}
                onDragOver={(event) => { event.preventDefault(); setHot(true); }}
                onDragLeave={() => setHot(false)}
                onDrop={(event) => { event.preventDefault(); setHot(false); choose(event.dataTransfer.files?.[0]); }}
              >
                <p>{file ? file.name : "Drop an Azure Pricing Calculator export here"}</p>
                <label className="btn quiet">
                  Choose file
                  <input className="visually-hidden" type="file" accept=".xlsx,.xls,.csv,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/json" onChange={(event) => choose(event.target.files?.[0])} />
                </label>
                <p className="muted">.xlsx, .csv, or .json. The original bytes are stored with a SHA-256 checksum. Save older .xls files as .xlsx first.</p>
              </div>
              <Field label="Azure Pricing Calculator URL" hint="In the calculator, choose Share and paste that link. A home-page link is not enough.">
                <input className="text-input" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://azure.microsoft.com/en-us/pricing/calculator/..." inputMode="url" aria-invalid={Boolean(urlCheck && !urlCheck.ok)} />
              </Field>
              {urlCheck && !urlCheck.ok ? <p className="warn">{urlCheck.error}</p> : <p className="muted">Links look like https://azure.microsoft.com/.../pricing/calculator/... or https://azure.com/e/...</p>}
              <TagFields terms={terms} value={tags} onChange={setTags} />
              <Field label="Environment, optional">
                <input className="text-input" value={environment} onChange={(event) => setEnvironment(event.target.value)} placeholder="Production, Canada Central" />
              </Field>
              <Field label="Notes, optional">
                <textarea className="text-input" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="What this export is for" />
              </Field>
              <label className="check-line"><input type="checkbox" checked={negotiated} onChange={(event) => setNegotiated(event.target.checked)} /> Negotiated pricing</label>
              {lineMap ? <LineMapper mapping={lineMap} value={columnMap} onChange={setColumnMap} /> : null}
              {error ? <p className="warn">{error}</p> : null}
              <div className="btn-row">
                <button className="btn primary" type="button" disabled={busy} onClick={() => void submit()}>{busy ? "Saving…" : "Save costing sheet"}</button>
                <button className="btn quiet" type="button" disabled={busy} onClick={close}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
