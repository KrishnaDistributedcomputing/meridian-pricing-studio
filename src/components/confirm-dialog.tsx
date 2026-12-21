"use client";

import { useEffect, useId, useState } from "react";
import { DialogFrame } from "./dialog-frame";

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
  const detailId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setError("");
  }, [open, title, item]);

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
    <DialogFrame title={title} descriptionId={detailId} onClose={onCancel} closeDisabled={busy} confirm>
      <h2>{title}</h2>
      <p id={detailId}>
        <strong>{item}</strong>
        {detail ? ` ${detail}` : ""}
      </p>
      {error ? <p className="warn">{error}</p> : null}
      <div className="btn-row">
        <button className="btn" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="btn danger" type="button" disabled={busy} onClick={() => void run()}>{busy ? "Working…" : confirmLabel}</button>
      </div>
    </DialogFrame>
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
