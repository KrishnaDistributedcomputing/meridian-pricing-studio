"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CANVAS_FILE_BYTES, parseCanvas, serializeCanvas, type CanvasDraft } from "@/lib/calculator/canvas-file";
import { useDisplayFormat } from "@/lib/display-client";
import { readSession } from "@/lib/session-client";
import { api } from "../api";
import { Dialog } from "../ui";
import { CostField } from "../cost-field";
import { Icon } from "./icons";
import s from "./canvas-dialog.module.css";

export type SavedCanvas = { id: string; name: string; revision: number; updatedAt: string };

type Props = {
  mode: "save" | "open";
  canvas: CanvasDraft;
  saved?: SavedCanvas;
  close: () => void;
  onSaved: (name: string, record?: SavedCanvas) => void;
  onOpen: (data: CanvasDraft, record?: SavedCanvas) => string | undefined;
};

const endpoint = "/api/calculator/canvases";

function downloadFile(name: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.download = (name.replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 80) || "canvas") + ".meridian.json";
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function CanvasDialog({ mode, canvas, saved, close, onSaved, onOpen }: Props) {
  const saving = mode === "save";
  const [name, setName] = useState(canvas.name);
  const [account, setAccount] = useState<"checking" | "guest" | "ready" | "offline">("checking");
  const [records, setRecords] = useState<SavedCanvas[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const { dateTime } = useDisplayFormat();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setAccount("checking");
    async function checkAccount() {
      const user = await readSession(true);
      if (signal.aborted) return;
      if (!user) return setAccount("guest");
      const list = await api<{ canvases: SavedCanvas[] }>(endpoint, { signal, cache: "no-store" });
      if (signal.aborted) return;
      if (!Array.isArray(list.canvases)) throw new Error("Could not load saved canvases.");
      setRecords(list.canvases);
      setAccount("ready");
    }
    void checkAccount().catch(() => {
      if (!signal.aborted) setAccount("offline");
    });
    return () => controller.abort();
  }, [saving, attempt]);

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not finish this action. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function save(target: "private" | "copy" | "file") {
    void run(async () => {
      const title = name.trim();
      if (!title) throw new Error("Enter a canvas name.");
      const json = serializeCanvas({ ...canvas, name: title });
      if (target === "file") {
        downloadFile(title, json);
        onSaved(title);
        return;
      }
      const update = target === "private" && saved;
      const record = await api<SavedCanvas>(endpoint, {
        method: "POST", signal: AbortSignal.timeout(30000),
        body: JSON.stringify(update ? { json, id: update.id, revision: update.revision } : { json }),
      });
      if (!record.id || !record.revision) throw new Error("Could not confirm the save. Check your saved canvases.");
      onSaved(record.name, record);
    });
  }

  function openSaved(item: SavedCanvas) {
    void run(async () => {
      const { json, ...record } = await api<SavedCanvas & { json: string }>(endpoint + "?id=" + encodeURIComponent(item.id), {
        cache: "no-store", signal: AbortSignal.timeout(30000),
      });
      if (record.id !== item.id) throw new Error("This canvas is no longer available. Reopen the list to refresh it.");
      const message = onOpen(parseCanvas(json), record);
      if (message) setError(message);
    });
  }

  function openFile(input: File) {
    void run(async () => {
      if (input.size > CANVAS_FILE_BYTES) throw new Error("Choose a Meridian canvas file up to " + CANVAS_FILE_BYTES / 1048576 + " MiB.");
      const message = onOpen(parseCanvas(await input.text()));
      if (message) setError(message);
    });
  }

  const member = account === "ready";
  const valid = !busy && !!name.trim();
  if (typeof document === "undefined") return null;
  return createPortal(
    <Dialog open title={saving ? "Save canvas" : "Open canvas"} onClose={close} closeDisabled={busy}>
      <form className={s.body} onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        if (saving && valid && account !== "checking") save(member ? "private" : "file");
      }}>
        {saving && <CostField label="Canvas name" help="Choose a name you can recognize when reopening the design." example="Orders portal · production">
          <input className="text-input" required maxLength={90} value={name} autoComplete="off" disabled={busy}
            onChange={event => setName(event.target.value)} />
        </CostField>}
        <div className={s.note}>
          <Icon name="network" size={22} />
          <div>
            <strong>Design and configuration only</strong>
            <p>Canvas saves exclude customer pricing and workbook files.
              {(!saving || !canvas.workbook) && " Retail designs keep sizing notes and refresh Azure prices when opened."}
              {saving && canvas.workbook && " Each service keeps its workbook row number, name, role and quantity. Workbook notes and rates are excluded."}
              {(!saving || canvas.workbook) && " Load the matching workbook before opening a workbook design."}</p>
          </div>
        </div>
        {!saving && <p>Opening a canvas replaces the current design. Save any changes you want to keep first.</p>}
        {account === "checking" && <p role="status">Checking your workspace…</p>}
        {account === "guest" && <p>Sign in to keep private canvases in your workspace. You can use a JSON file on this device now.</p>}
        {account === "offline" && <p role="status">Private canvases are unavailable. You can still use a local file.{" "}
          <button type="button" className="text-btn" disabled={busy} onClick={() => setAttempt(attempt + 1)}>Try again</button>
        </p>}
        {member && saving && <p>{saved
          ? "Save changes to “" + saved.name + "” or save a separate copy. Your current revision is " + saved.revision + "."
          : "Only you can open this canvas in your workspace."}</p>}
        {member && !saving && <section className={s.library}>
          <h3>My saved canvases</h3>
          {records.length ? <ul>{records.map(item => <li key={item.id}>
            <div><strong>{item.name}</strong><small>Revision {item.revision} · <time dateTime={item.updatedAt}>{dateTime(item.updatedAt)}</time></small></div>
            <button type="button" className="btn" disabled={busy} aria-label={"Open " + item.name} onClick={() => openSaved(item)}>Open</button>
          </li>)}</ul> : <p>You haven’t saved a canvas in this workspace yet.</p>}
        </section>}
        {error && <p className={s.alert} role="alert">{error}</p>}
        {busy && <p role="status">{saving ? "Saving canvas…" : "Opening canvas…"}</p>}
        <div className={s.actions}>
          <button className="btn quiet" type="button" onClick={close} disabled={busy}>Cancel</button>
          {saving ? <>
            <button className={member ? "btn" : "btn primary"} type="button" disabled={!valid} onClick={() => save("file")}>
              <Icon name="download" size={16} />Download file
            </button>
            {member && saved && <button type="button" className="btn" disabled={!valid} onClick={() => save("copy")}>Save as copy</button>}
            {member && <button className="btn primary" type="submit" disabled={!valid}>{saved ? "Save changes" : "Save canvas"}</button>}
          </> : <>
            <input hidden type="file" ref={file} accept=".json,application/json" aria-label="Choose a canvas file" onChange={event => {
              const input = event.target.files?.[0];
              event.target.value = "";
              if (input) openFile(input);
            }} />
            <button type="button" className="btn primary" disabled={busy} onClick={() => file.current?.click()}>Open file</button>
          </>}
        </div>
      </form>
    </Dialog>, document.body,
  );
}
