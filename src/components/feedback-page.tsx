"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import {
  CATEGORY_LABEL,
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  STATUS_LABEL,
  type FeedbackCategory,
  type FeedbackItem,
  type FeedbackStatus,
} from "@/lib/feedback-core";
import { api } from "./api";
import { Field } from "./ui";

type Draft = {
  category: FeedbackCategory;
  summary: string;
  details: string;
  service: string;
  sku: string;
  region: string;
  expected: string;
  sheetId: string;
  page: string;
};

const PLACEHOLDER: Record<FeedbackCategory, string> = {
  "missing-price": "e.g. Premium SSD v2 IOPS charge is not in the disk options",
  "wrong-price": "e.g. D4s v5 in Canada Central is lower than the Azure calculator",
  "missing-field": "e.g. No way to set the number of App Service instances per slot",
  "missing-service": "e.g. Azure Managed Grafana is not in the catalog",
  other: "What should we know?",
};

function stamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function fromParams(params: URLSearchParams): Draft {
  const category = FEEDBACK_CATEGORIES.includes(params.get("category") as FeedbackCategory) ? (params.get("category") as FeedbackCategory) : "missing-price";
  const get = (key: string, max: number) => (params.get(key) ?? "").slice(0, max);
  return {
    category,
    summary: get("summary", 160),
    details: "",
    service: get("service", 140),
    sku: get("sku", 140),
    region: get("region", 40),
    expected: "",
    sheetId: get("sheet", 64),
    page: get("page", 300),
  };
}

export function FeedbackPage() {
  const params = useSearchParams();
  const [draft, setDraft] = useState<Draft>(() => fromParams(new URLSearchParams(params.toString())));
  const [mine, setMine] = useState<FeedbackItem[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [tab, setTab] = useState<"send" | "inbox">(params.get("tab") === "inbox" ? "inbox" : "send");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function reload() {
    const data = await api<{ items: FeedbackItem[]; canManage: boolean }>("/api/feedback");
    setMine(data.items);
    setCanManage(data.canManage);
  }

  useEffect(() => {
    void reload().catch((reason: Error) => setError(reason.message));
  }, []);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const pricing = draft.category === "missing-price" || draft.category === "wrong-price" || draft.category === "missing-service";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/feedback", { method: "POST", body: JSON.stringify(draft) });
      setNotice("Thanks. Your feedback was sent to the workspace administrators. You can follow its status below.");
      setDraft({ ...fromParams(new URLSearchParams()), category: draft.category });
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send feedback.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="kicker">Help us improve</div>
          <h1>Feedback</h1>
          <p>Tell us about a field the estimator is missing, a pricing item that is missing or looks wrong, or an Azure service you need. Administrators review every report.</p>
        </div>
      </header>
      {canManage ? (
        <div className="admin-tabs" role="tablist" aria-label="Feedback">
          <button type="button" role="tab" aria-selected={tab === "send"} className={tab === "send" ? "is-active" : ""} onClick={() => setTab("send")}>Send feedback</button>
          <button type="button" role="tab" aria-selected={tab === "inbox"} className={tab === "inbox" ? "is-active" : ""} onClick={() => setTab("inbox")}>Inbox</button>
        </div>
      ) : null}
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {notice ? <p className="good" role="status">{notice}</p> : null}

      {tab === "inbox" && canManage ? <Inbox /> : (
        <div className="feedback-layout">
          <form className="card pad feedback-form" onSubmit={(event) => void submit(event)}>
            <fieldset className="feedback-kinds">
              <legend>What is it about?</legend>
              {FEEDBACK_CATEGORIES.map((category) => (
                <label key={category} className={`kind ${draft.category === category ? "on" : ""}`}>
                  <input type="radio" name="category" value={category} checked={draft.category === category} onChange={() => set("category", category)} />
                  {CATEGORY_LABEL[category]}
                </label>
              ))}
            </fieldset>
            <Field label="Summary"><input className="text-input" required minLength={4} maxLength={160} placeholder={PLACEHOLDER[draft.category]} value={draft.summary} onChange={(event) => set("summary", event.target.value)} /></Field>
            {pricing || draft.service || draft.sku ? (
              <div className="feedback-grid">
                <Field label="Azure service"><input className="text-input" maxLength={140} placeholder="e.g. Virtual Machines" value={draft.service} onChange={(event) => set("service", event.target.value)} /></Field>
                <Field label="SKU, tier or meter" hint="As shown on the sheet or the Azure price list, if you know it."><input className="text-input" maxLength={140} placeholder="e.g. Standard_D4s_v5" value={draft.sku} onChange={(event) => set("sku", event.target.value)} /></Field>
                <Field label="Region">
                  <select className="text-input" value={draft.region} onChange={(event) => set("region", event.target.value)}>
                    <option value="">Any or not sure</option>
                    {REGIONS.map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
                  </select>
                </Field>
                {draft.category === "wrong-price" || draft.category === "missing-price" ? (
                  <div className="span-all"><Field label="Expected price or source" hint="What you expected and where it came from, such as the Azure pricing calculator or your agreement price sheet.">
                    <input className="text-input" maxLength={500} placeholder="e.g. $0.192 / hour on azure.microsoft.com/pricing" value={draft.expected} onChange={(event) => set("expected", event.target.value)} />
                  </Field></div>
                ) : null}
              </div>
            ) : null}
            <Field label="Details"><textarea className="text-input" rows={5} maxLength={4000} placeholder="Steps, the configuration you tried, or anything that helps us reproduce it." value={draft.details} onChange={(event) => set("details", event.target.value)} /></Field>
            {draft.sheetId ? (
              <p className="muted feedback-context">Linked to <Link href={`/s/${encodeURIComponent(draft.sheetId)}`}>this pricing sheet</Link>. <button type="button" className="text-btn" onClick={() => setDraft((current) => ({ ...current, sheetId: "", page: "" }))}>Remove link</button></p>
            ) : null}
            <div className="btn-row">
              <button className="btn primary" type="submit" disabled={busy}>{busy ? "Sending…" : "Send feedback"}</button>
            </div>
          </form>
          <section className="card pad">
            <h2 className="feedback-h2">Your feedback</h2>
            {mine.length === 0 ? <p className="muted">Nothing sent yet.</p> : (
              <ul className="feedback-list">
                {mine.map((item) => (
                  <li key={item.id}>
                    <div className="feedback-row-head">
                      <b>{item.summary}</b>
                      <span className={`pill status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
                    </div>
                    <div className="muted">{CATEGORY_LABEL[item.category]} · {stamp(item.createdAt)}</div>
                    {item.adminNote ? <p className="feedback-note">{item.adminNote}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Inbox() {
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [status, setStatus] = useState<FeedbackStatus | "open" | "all">("open");
  const [category, setCategory] = useState<FeedbackCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});

  async function reload() {
    const data = await api<{ items: FeedbackItem[] }>("/api/feedback/inbox");
    setItems(data.items);
  }

  useEffect(() => {
    void reload().catch((reason: Error) => setError(reason.message));
  }, []);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (items ?? []).filter((item) =>
      (status === "all" || (status === "open" ? item.status === "new" || item.status === "planned" : item.status === status)) &&
      (category === "all" || item.category === category) &&
      (!needle || [item.summary, item.details, item.service, item.sku, item.author].some((value) => value.toLowerCase().includes(needle))),
    );
  }, [items, status, category, query]);
  const counts = useMemo(() => Object.fromEntries(FEEDBACK_STATUSES.map((value) => [value, (items ?? []).filter((item) => item.status === value).length])), [items]);

  async function triage(item: FeedbackItem, next: FeedbackStatus) {
    setError("");
    try {
      const data = await api<{ item: FeedbackItem }>(`/api/feedback/${item.id}`, { method: "PATCH", body: JSON.stringify({ status: next, adminNote: notes[item.id] ?? item.adminNote }) });
      setItems((current) => (current ?? []).map((entry) => (entry.id === item.id ? data.item : entry)));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update feedback.");
    }
  }

  if (!items) return <p className="muted">{error || "Loading the inbox…"}</p>;
  return (
    <section>
      {error ? <p className="warn" role="alert">{error}</p> : null}
      <div className="sheet-filters">
        <input className="text-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search summary, service, SKU or person" aria-label="Search feedback" />
        <select className="text-input" value={status} onChange={(event) => setStatus(event.target.value as typeof status)} aria-label="Filter by status">
          <option value="open">Open ({counts.new + counts.planned})</option>
          {FEEDBACK_STATUSES.map((value) => <option key={value} value={value}>{STATUS_LABEL[value]} ({counts[value]})</option>)}
          <option value="all">All ({items.length})</option>
        </select>
        <select className="text-input" value={category} onChange={(event) => setCategory(event.target.value as typeof category)} aria-label="Filter by kind">
          <option value="all">All kinds</option>
          {FEEDBACK_CATEGORIES.map((value) => <option key={value} value={value}>{CATEGORY_LABEL[value]}</option>)}
        </select>
        <a className="btn quiet" href="/api/feedback/inbox.csv">Download CSV</a>
      </div>
      {visible.length === 0 ? <p className="muted">{items.length ? "Nothing matches these filters." : "No feedback yet."}</p> : (
        <ul className="feedback-inbox">
          {visible.map((item) => (
            <li key={item.id} className="card pad">
              <div className="feedback-row-head">
                <b>{item.summary}</b>
                <span className={`pill status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
              </div>
              <div className="muted">{CATEGORY_LABEL[item.category]} · {item.author} · {stamp(item.createdAt)}</div>
              {item.service || item.sku || item.region || item.expected ? (
                <dl className="feedback-facts">
                  {item.service ? <><dt>Service</dt><dd>{item.service}</dd></> : null}
                  {item.sku ? <><dt>SKU</dt><dd>{item.sku}</dd></> : null}
                  {item.region ? <><dt>Region</dt><dd>{REGIONS.find((region) => region.id === item.region)?.name ?? item.region}</dd></> : null}
                  {item.expected ? <><dt>Expected</dt><dd>{item.expected}</dd></> : null}
                </dl>
              ) : null}
              {item.details ? <p className="feedback-details">{item.details}</p> : null}
              {item.sheetId ? <p className="muted">From <Link href={`/s/${encodeURIComponent(item.sheetId)}`}>a pricing sheet</Link> (opens if you have access).</p> : item.page ? <p className="muted">From {item.page}</p> : null}
              <div className="feedback-triage">
                <input className="text-input" aria-label="Reply to the person who sent it" placeholder="Reply shown to the person who sent it (optional)" maxLength={2000} value={notes[item.id] ?? item.adminNote} onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))} />
                {FEEDBACK_STATUSES.filter((value) => value !== "new").map((value) => (
                  <button key={value} type="button" className={`btn ${item.status === value ? "primary" : "quiet"}`} onClick={() => void triage(item, value)}>{value === "planned" ? "Plan" : value === "done" ? "Mark done" : "Won't do"}</button>
                ))}
                {item.status !== "new" ? <button type="button" className="text-btn" onClick={() => void triage(item, "new")}>Reopen</button> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
