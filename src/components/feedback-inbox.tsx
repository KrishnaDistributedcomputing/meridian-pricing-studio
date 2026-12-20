"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { useDisplayFormat } from "@/lib/display-client";
import {
  CATEGORY_LABEL, FEEDBACK_CATEGORIES, FEEDBACK_PRODUCTS, FEEDBACK_STATUSES, FEEDBACK_TYPES,
  PRODUCT_LABEL, STATUS_LABEL, TYPE_LABEL, type FeedbackItem, type FeedbackStatus,
} from "@/lib/feedback-core";
import { api } from "./api";
import styles from "./feedback-inbox.module.css";
import { Field } from "./ui";

const PAGE_SIZE = 25;
const defaults = { query: "", product: "all", type: "all", category: "all", status: "open" };
const actions: Record<FeedbackStatus, string> = { new: "Reopen", planned: "Plan", done: "Mark done", declined: "Won't do" };

export function FeedbackInbox() {
  const { dateTime } = useDisplayFormat();
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [filters, setFilters] = useState(defaults);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api<{ items: FeedbackItem[] }>("/api/feedback/inbox", { signal: controller.signal })
      .then((data) => setItems(data.items))
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, []);

  function filter(changes: Partial<typeof defaults>) {
    setFilters((current) => ({ ...current, ...changes }));
    setLimit(PAGE_SIZE);
    setNotice("");
  }

  const visible = useMemo(() => {
    const { status, product, type, category, query } = filters;
    const needle = query.trim().toLowerCase();
    return (items ?? []).filter((item) =>
      (status === "all" || (status === "open" ? item.status === "new" || item.status === "planned" : item.status === status)) &&
      (product === "all" || item.product === product) &&
      (type === "all" || item.type === type) &&
      (category === "all" || item.category === category) &&
      (!needle || [item.summary, item.details, item.service, item.sku, item.author, item.organization,
        PRODUCT_LABEL[item.product], TYPE_LABEL[item.type], item.region, item.adminNote, item.id]
        .some((value) => value?.toLowerCase().includes(needle))),
    );
  }, [items, filters]);
  const counts = useMemo(() => Object.fromEntries(FEEDBACK_STATUSES.map((status) =>
    [status, (items ?? []).filter((item) => item.status === status).length],
  )), [items]);

  async function triage(item: FeedbackItem, status: FeedbackStatus) {
    if (saving) return;
    setSaving(item.id);
    setNotice("");
    setError("");
    try {
      const data = await api<{ item: FeedbackItem }>(`/api/feedback/${item.id}`, {
        method: "PATCH", body: JSON.stringify({ status, adminNote: notes[item.id] ?? item.adminNote }),
      });
      setItems((current) => (current ?? []).map((entry) => (entry.id === item.id ? data.item : entry)));
      setNotes((current) => ({ ...current, [item.id]: data.item.adminNote }));
      setNotice(`Saved “${item.summary}” · ${STATUS_LABEL[data.item.status]}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update feedback.");
    } finally {
      setSaving("");
    }
  }

  if (!items) return error ? <p className="warn" role="alert">{error}</p> : <p role="status" className="muted">Loading the inbox…</p>;
  return (
    <section aria-label="Feedback inbox" className={styles.inbox}>
      <div className={styles.search}>
        <input className="text-input" type="search" value={filters.query} onChange={(event) => filter({ query: event.target.value })}
          placeholder="Search reports, services, SKUs, people or organizations" aria-label="Search feedback" />
        <a className="btn quiet" href="/api/feedback/inbox.csv" title="Download all reports, regardless of filters">Download CSV</a>
      </div>
      <div className={styles.filters}>
        <Field label="Product">
          <select className="text-input" aria-label="Filter by product" value={filters.product} onChange={(event) => filter({ product: event.target.value })}>
            <option value="all">All products</option>
            {FEEDBACK_PRODUCTS.map((value) => <option key={value} value={value}>{PRODUCT_LABEL[value]}</option>)}
            <option value="unclassified">{PRODUCT_LABEL.unclassified}</option>
          </select>
        </Field>
        <Field label="Feedback type">
          <select className="text-input" aria-label="Filter by type" value={filters.type} onChange={(event) => filter({ type: event.target.value })}>
            <option value="all">All types</option>
            {FEEDBACK_TYPES.map((value) => <option key={value} value={value}>{TYPE_LABEL[value]}</option>)}
            <option value="unclassified">{TYPE_LABEL.unclassified}</option>
          </select>
        </Field>
        <Field label="Category">
          <select className="text-input" aria-label="Filter by category" value={filters.category} onChange={(event) => filter({ category: event.target.value })}>
            <option value="all">All categories</option>
            {FEEDBACK_CATEGORIES.map((value) => <option key={value} value={value}>{CATEGORY_LABEL[value]}</option>)}
          </select>
        </Field>
        <Field label="Status">
          <select className="text-input" aria-label="Filter by status" value={filters.status} onChange={(event) => filter({ status: event.target.value })}>
            <option value="open">Open ({counts.new + counts.planned})</option>
            {FEEDBACK_STATUSES.map((value) => <option key={value} value={value}>{STATUS_LABEL[value]} ({counts[value]})</option>)}
            <option value="all">All ({items.length})</option>
          </select>
        </Field>
      </div>
      <div className={styles.results}>
        <span role="status">{visible.length} of {items.length} {items.length === 1 ? "report" : "reports"}</span>
        <button className="text-btn" type="button" onClick={() => filter(defaults)}>Reset filters</button>
      </div>
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {notice ? <p className="good" role="status">{notice}</p> : null}
      {visible.length === 0 ? <p className="muted">{items.length ? "Nothing matches these filters." : "No feedback yet."}</p> : (
        <ul className="feedback-inbox">
          {visible.slice(0, limit).map((item) => (
            <li key={item.id} className="card pad" aria-busy={saving === item.id}>
              <div className={styles.tags}>
                {item.product === "unclassified" && item.type === "unclassified" ? <span className="pill quiet">Earlier feedback</span> : (
                  <>
                    <strong>{PRODUCT_LABEL[item.product]}</strong>
                    <span className="pill">{TYPE_LABEL[item.type]}</span>
                  </>
                )}
                {item.category !== "other" ? <span className="muted">{CATEGORY_LABEL[item.category]}</span> : null}
                <span className={`pill status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
              </div>
              <h3>{item.summary}</h3>
              <div className={styles.meta}>{item.author}{item.organization ? ` · ${item.organization}` : ""} · <time dateTime={item.createdAt}>{dateTime(item.createdAt)}</time></div>
              {item.details ? <p className="feedback-details">{item.details}</p> : null}
              {item.service || item.sku || item.region || item.expected ? (
                <dl className="feedback-facts">
                  {item.service ? <><dt>Service</dt><dd>{item.service}</dd></> : null}
                  {item.sku ? <><dt>SKU</dt><dd>{item.sku}</dd></> : null}
                  {item.region ? <><dt>Region</dt><dd>{REGIONS.find((region) => region.id === item.region)?.name ?? item.region}</dd></> : null}
                  {item.expected ? <><dt>Expected</dt><dd>{item.expected}</dd></> : null}
                </dl>
              ) : null}
              {item.sheetId ? <p className={styles.meta}>From <Link href={`/s/${encodeURIComponent(item.sheetId)}`}>a what-if sheet</Link> (opens if you have access).</p> : item.page ? <p className={styles.meta}>From {item.page}</p> : null}
              <div className="feedback-triage">
                <input className="text-input" aria-label="Reply to the person who sent it" placeholder="Reply visible to the sender (optional)" maxLength={2000}
                  disabled={saving === item.id} value={notes[item.id] ?? item.adminNote} onChange={(event) => setNotes({ ...notes, [item.id]: event.target.value })} />
                {(notes[item.id] ?? item.adminNote) !== item.adminNote ? (
                  <button type="button" className="btn primary" disabled={!!saving} onClick={() => void triage(item, item.status)}>Save reply</button>
                ) : null}
                {FEEDBACK_STATUSES.filter((value) => value !== item.status).map((value) => (
                  <button key={value} type="button" disabled={!!saving} className="btn quiet" onClick={() => void triage(item, value)}>{actions[value]}</button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {visible.length > limit ? <button type="button" className="btn quiet" onClick={() => setLimit(limit + PAGE_SIZE)}>Show more reports</button> : null}
    </section>
  );
}
