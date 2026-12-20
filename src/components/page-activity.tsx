"use client";

import { useDisplayFormat } from "@/lib/display-client";
import "./page-activity.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, CHANGED_EVENT } from "./api";
import { timeAgo } from "@/lib/activity-core";

type Item = { id: string; at: string; actor: string; self: boolean; action: string; subject: string; href: string | null };

const AREAS: [string, string][] = [
  ["all", "Everything"],
  ["sheets", "What-if sheets"],
  ["estimates", "Calculator estimates"],
  ["customers", "Customers"],
  ["capacity", "Capacity requests"],
  ["teams", "Teams"],
  ["organization", "Organization"],
  ["feedback", "Feedback"],
  ["admin", "Admin"],
  ["account", "Your account"],
];

/** The organization's audit trail on its own page: who changed what, and when. */
export function ActivityPage() {
  const { dateTime } = useDisplayFormat();
  const [area, setArea] = useState("all");
  const [items, setItems] = useState<Item[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const latest = useRef(area);

  const load = useCallback(async () => {
    latest.current = area;
    try {
      const data = await api<{ items: Item[] }>(`/api/activity?scope=${encodeURIComponent(area)}&limit=100`);
      if (latest.current === area) {
        setItems(data.items);
        setNow(Date.now());
      }
    } catch {
      if (latest.current === area) setItems([]);
    }
  }, [area]);

  useEffect(() => {
    setItems(null);
    void load();
    const changed = () => void load();
    window.addEventListener(CHANGED_EVENT, changed);
    const tick = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    return () => {
      clearInterval(tick);
      window.removeEventListener(CHANGED_EVENT, changed);
    };
  }, [load]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="kicker">Organization</div>
          <h1>Audit trail</h1>
          <p>Who changed what in this organization, and when. Repeated edits by one person fold into one line, and changes to things you cannot open are left out.</p>
        </div>
      </header>
      <div className="sheet-filters">
        <select className="text-input" style={{ maxWidth: 280 }} aria-label="Show changes to" value={area} onChange={(event) => setArea(event.target.value)}>
          {AREAS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {items ? <span className="muted">{items.length} {items.length === 1 ? "change" : "changes"}</span> : null}
      </div>
      <section className="card pad page-activity" aria-label="Audit trail">
        {items === null ? <p className="muted">Loading…</p> : items.length === 0 ? (
          <p className="page-activity-empty">No changes yet. Edits will show up in this list.</p>
        ) : (
          <ol className="page-activity-list">
            {items.map((item) => (
              <li key={item.id} className="page-activity-item">
                <span className="page-activity-text">
                  <strong>{item.actor}</strong> {item.action}
                  {item.subject ? <> {item.href ? <a href={item.href}>{item.subject}</a> : <em>{item.subject}</em>}</> : null}
                </span>
                <time className="page-activity-time" dateTime={item.at} title={dateTime(item.at)}>{timeAgo(item.at, now)}</time>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
