"use client";

import "./page-activity.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { api, CHANGED_EVENT } from "./api";
import { scopeForPath, scopeToQuery, timeAgo } from "@/lib/activity-core";

type Item = { id: string; at: string; actor: string; self: boolean; action: string; subject: string; href: string | null };

/** The short audit trail at the foot of every studio page: who changed what here, and when. */
export function PageActivity() {
  const pathname = usePathname() ?? "/";
  const scope = scopeForPath(pathname);
  const query = scope ? scopeToQuery(scope) : "";
  const [items, setItems] = useState<Item[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const latest = useRef(query);

  const load = useCallback(async () => {
    if (!query) return;
    latest.current = query;
    try {
      const data = await api<{ items: Item[] }>(`/api/activity?${query}`);
      if (latest.current === query) {
        setItems(data.items);
        setNow(Date.now());
      }
    } catch {
      if (latest.current === query) setItems([]);
    }
  }, [query]);

  useEffect(() => {
    setItems(null);
    void load();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Changes arrive in bursts (autosave), so wait for a quiet moment before reloading.
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 1500);
    };
    const visible = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener(CHANGED_EVENT, changed);
    document.addEventListener("visibilitychange", visible);
    const tick = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
      window.removeEventListener(CHANGED_EVENT, changed);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [load]);

  if (!scope || items === null) return null;
  const heading = scope.kind === "resource" ? `Changes to this ${scope.resourceType}` : scope.kind === "all" ? "Recent changes" : "Recent changes here";

  return (
    <section className="page-activity" aria-label="Audit trail">
      <h2 className="page-activity-title">{heading}</h2>
      {items.length === 0 ? (
        <p className="page-activity-empty">No changes yet. Edits made here will show up in this list.</p>
      ) : (
        <ol className="page-activity-list">
          {items.map((item) => (
            <li key={item.id} className="page-activity-item">
              <span className="page-activity-text">
                <strong>{item.actor}</strong> {item.action}
                {item.subject ? (
                  <>
                    {" "}
                    {item.href ? <a href={item.href}>{item.subject}</a> : <em>{item.subject}</em>}
                  </>
                ) : null}
              </span>
              <time className="page-activity-time" dateTime={item.at} title={new Date(item.at).toLocaleString()}>
                {timeAgo(item.at, now)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
