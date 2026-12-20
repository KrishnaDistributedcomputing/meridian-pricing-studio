"use client";

import { useEffect, useState } from "react";
import { api } from "./api";

type Run = { id: number; trigger: string; startedAt: string; finishedAt: string | null; checked: number; refreshed: number; changed: number; failed: number; pruned: number; remaining: number; error: string | null };
type Stats = { saved: number; inUse: number; due: number; oldest: string | null; newest: string | null };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "—");

/** Platform admins: the saved retail prices and the scheduled job that keeps them fresh. */
export function SavedPricesAdmin() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    const data = await api<{ stats: Stats; runs: Run[] }>("/api/prices/refresh");
    setStats(data.stats);
    setRuns(data.runs);
  }

  useEffect(() => {
    void load().catch((reason: Error) => setError(reason.message));
  }, []);

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      await api("/api/prices/refresh", { method: "POST" });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Refresh failed.");
    } finally {
      setBusy(false);
    }
  }

  const last = runs[0];
  return (
    <section className="card pad pricing-admin">
      <h2>Saved retail prices</h2>
      <p className="muted">
        Every price lookup is saved in the database. A scheduled job runs daily at 09:47 UTC and re-fetches lookups that expire within 20 hours,
        if someone used them in the last 14 days, so people rarely wait on Microsoft. Lookups unused for 30 days are removed.
      </p>
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {stats ? (
        <dl className="pricing-admin-facts">
          <dt>Saved lookups</dt>
          <dd>{stats.saved.toLocaleString()} ({stats.inUse.toLocaleString()} used in the last 14 days)</dd>
          <dt>Due for refresh</dt>
          <dd>{stats.due.toLocaleString()}</dd>
          <dt>Fetched</dt>
          <dd>Oldest {when(stats.oldest)} · newest {when(stats.newest)}</dd>
          <dt>Last run</dt>
          <dd>
            {last
              ? `${when(last.startedAt)} (${last.trigger}): ${last.refreshed} refreshed, ${last.changed} with new prices, ${last.failed} failed, ${last.pruned} removed, ${last.remaining} still due${last.error ? `. Error: ${last.error}` : ""}`
              : "Not run yet"}
          </dd>
        </dl>
      ) : <p className="muted">Loading…</p>}
      <div className="btn-row">
        <button type="button" className="btn" disabled={busy} onClick={() => void refresh()}>{busy ? "Refreshing…" : "Refresh now"}</button>
      </div>
    </section>
  );
}
