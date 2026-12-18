"use client";

import { useEffect, useState } from "react";
import { CATEGORY_LABEL, FEEDBACK_CATEGORIES, type FeedbackCategory } from "@/lib/feedback-core";
import { api } from "./api";
import { Dialog, Field } from "./ui";

type ActivityEvent = { at: string; event: string; actor: string };

/** Which audit trail a page shows: a type, and an id for pages about one thing. */
export function activityFor(pathname: string): { type: string; id?: string } | null {
  const one = (prefix: string) => (pathname.startsWith(prefix) ? decodeURIComponent(pathname.slice(prefix.length).split("/")[0] ?? "") : "");
  if (one("/s/")) return { type: "sheet", id: one("/s/") };
  if (one("/estimates/")) return { type: "estimate", id: one("/estimates/") };
  const types: Record<string, string> = {
    "/sheets": "sheet",
    "/overview": "sheet",
    "/customers": "customer",
    "/capacity": "capacity_request",
    "/teams": "team",
    "/organization": "organization",
  };
  return types[pathname] ? { type: types[pathname] } : null;
}

/** "sheet_edited" reads as "Sheet edited". */
export function eventLabel(event: string): string {
  const text = event.replace(/[_.]+/g, " ").trim();
  return text ? text[0].toUpperCase() + text.slice(1) : "Changed";
}

function ago(value: string): string {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Bottom of every signed-in page: send feedback about this page, and its last few changes. */
export function PageExtras({ pathname }: { pathname: string }) {
  const target = activityFor(pathname);
  const key = target ? `${target.type}:${target.id ?? ""}` : "";
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [showTrail, setShowTrail] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setEvents(null);
    setShowTrail(false);
  }, [key]);

  useEffect(() => {
    if (!showTrail || !target || events) return;
    const query = new URLSearchParams({ type: target.type, ...(target.id ? { id: target.id } : {}) });
    void api<{ events: ActivityEvent[] }>(`/api/activity?${query}`)
      .then((data) => setEvents(data.events))
      .catch(() => setEvents([]));
  }, [showTrail, target, events]);

  return (
    <div className="page-extras">
      <div className="page-extras-row">
        {target ? (
          <button type="button" className="text-btn" aria-expanded={showTrail} onClick={() => setShowTrail((value) => !value)}>
            {showTrail ? "Hide recent changes" : "Recent changes"}
          </button>
        ) : <span />}
        <button type="button" className="btn quiet" onClick={() => setOpen(true)}>Send feedback</button>
      </div>
      {showTrail ? (
        events === null ? <p className="muted">Loading…</p> : events.length === 0 ? <p className="muted">No changes recorded yet.</p> : (
          <ol className="audit-trail">
            {events.map((item, index) => (
              <li key={`${item.at}-${index}`}>
                <b>{eventLabel(item.event)}</b> <span className="muted">by {item.actor} · <time dateTime={item.at} title={new Date(item.at).toLocaleString()}>{ago(item.at)}</time></span>
              </li>
            ))}
          </ol>
        )
      ) : null}
      <FeedbackDialog open={open} onClose={() => setOpen(false)} page={pathname} sheetId={target?.type === "sheet" ? target.id : undefined} />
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
