"use client";

import { useEffect, useState } from "react";
import { CATEGORY_LABEL, FEEDBACK_CATEGORIES, type FeedbackCategory } from "@/lib/feedback-core";
import { api } from "./api";
import { Dialog, Field } from "./ui";

/** Bottom of every signed-in page: send feedback about this page. */
export function PageExtras({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const sheetId = pathname.startsWith("/s/") ? decodeURIComponent(pathname.slice(3).split("/")[0] ?? "") : undefined;
  return (
    <div className="page-extras">
      <div className="page-extras-row">
        <span className="muted">Something missing or wrong on this page?</span>
        <button type="button" className="btn quiet" onClick={() => setOpen(true)}>Send feedback</button>
      </div>
      <FeedbackDialog open={open} onClose={() => setOpen(false)} page={pathname} sheetId={sheetId} />
    </div>
  );
}

function FeedbackDialog({ open, onClose, page, sheetId }: { open: boolean; onClose: () => void; page: string; sheetId?: string }) {
  const [category, setCategory] = useState<FeedbackCategory>("other");
  const [summary, setSummary] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSummary("");
    setDetails("");
    setError("");
    setSent(false);
  }, [open]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/feedback", { method: "POST", body: JSON.stringify({ category, summary, details, page, sheetId: sheetId ?? "" }) });
      setSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send feedback.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Feedback on this page" open={open} onClose={onClose}>
      {sent ? (
        <div className="stack">
          <p className="good">Thanks. It was sent with a link to this page. Follow its status and the fix on the <a href="/feedback">Feedback</a> page.</p>
          <button type="button" className="btn quiet" onClick={onClose}>Close</button>
        </div>
      ) : (
        <form className="stack" onSubmit={(event) => void send(event)}>
          <Field label="What is it about?">
            <select className="text-input" value={category} onChange={(event) => setCategory(event.target.value as FeedbackCategory)}>
              {FEEDBACK_CATEGORIES.map((value) => <option key={value} value={value}>{CATEGORY_LABEL[value]}</option>)}
            </select>
          </Field>
          <Field label="Summary"><input className="text-input" required minLength={4} maxLength={160} value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="What should change?" /></Field>
          <Field label="Details, optional"><textarea className="text-input" rows={4} maxLength={4000} value={details} onChange={(event) => setDetails(event.target.value)} /></Field>
          <p className="muted">Sent with this page: {page}</p>
          {error ? <p className="warn" role="alert">{error}</p> : null}
          <div className="btn-row">
            <button className="btn primary" type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
            <button className="btn quiet" type="button" onClick={onClose}>Cancel</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
