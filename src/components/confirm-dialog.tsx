"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useDialogFocus } from "./use-dialog-focus";

export type ConfirmAsk = {
  title: string;
  item: string;
  detail: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
};

export function ConfirmDialog({
  open,
  title,
  item,
  detail,
  confirmLabel = "Delete",
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  item: string;
  detail: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  const titleId = useId();
  const detailId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  busyRef.current = busy;
  useDialogFocus(open, panelRef, cancelRef);

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setError("");
    const frame = window.requestAnimationFrame(() => cancelRef.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!busyRef.current) onCancel();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = [...panelRef.current.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, onCancel, title, item]);

  if (!open) return null;

  async function run() {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That could not be completed.");
      setBusy(false);
    }
  }

  return (
    <div className="dialog-back confirm-back" onMouseDown={() => { if (!busy) onCancel(); }}>
      <div
        ref={panelRef}
        className="dialog confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={detailId}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={detailId}>
          <strong>{item}</strong>
          {detail ? ` ${detail}` : ""}
        </p>
        {error ? <p className="warn">{error}</p> : null}
        <div className="btn-row">
          <button ref={cancelRef} className="btn" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
          <button className="btn danger" type="button" disabled={busy} onClick={() => void run()}>{busy ? "Working…" : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

export function useConfirm() {
  const [ask, setAsk] = useState<ConfirmAsk | null>(null);
  function confirm(next: ConfirmAsk) {
    setAsk(next);
  }
  const dialog = (
    <ConfirmDialog
      open={ask != null}
      title={ask?.title ?? ""}
      item={ask?.item ?? ""}
      detail={ask?.detail ?? ""}
      confirmLabel={ask?.confirmLabel}
      onCancel={() => setAsk(null)}
      onConfirm={async () => {
        await ask?.onConfirm();
        setAsk(null);
      }}
    />
  );
  return { confirm, dialog };
}
