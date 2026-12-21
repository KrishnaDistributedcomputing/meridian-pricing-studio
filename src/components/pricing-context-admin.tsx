"use client";

import { useDisplayFormat } from "@/lib/display-client";
import { useEffect, useRef, useState } from "react";
import type { BuildStatus } from "@/lib/pricing-context/store";
import { api } from "./api";

const WHERE: Record<BuildStatus["database"], string> = {
  azure: "its own Azure database (PRICING_DATABASE_URL)",
  app: "the app database. Set PRICING_DATABASE_URL to move it to its own Azure database",
  local: "a separate local database for development",
};

/** Admin view of the Azure pricing context: where it lives, how fresh it is, and a rebuild button. */
export function PricingContextAdmin() {
  const { dateTime } = useDisplayFormat();
  const [status, setStatus] = useState<BuildStatus | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef(false);

  useEffect(() => {
    void api<BuildStatus>("/api/pricing-context/status").then(setStatus).catch((reason: Error) => setError(reason.message));
    return () => { stop.current = true; };
  }, []);

  async function run() {
    setRunning(true);
    setError("");
    stop.current = false;
    try {
      for (let step = 0; step < 200 && !stop.current; step += 1) {
        const next = await api<BuildStatus>("/api/pricing-context/build", { method: "POST" });
        setStatus(next);
        if (next.building?.error) throw new Error(next.building.error);
        if (!next.building) break;
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The build stopped.");
    } finally {
      setRunning(false);
    }
  }

  const building = status?.building;
  const share = building ? Math.min(99, Math.round(((building.phase + Math.min(building.pages / 30, 0.95)) / building.phases) * 100)) : 0;
  return (
    <section className="card pad pricing-admin">
      <h2>Azure pricing context</h2>
      <p className="muted">How every Azure service is costed: meters, units, tiers and which of pay as you go, reservations, savings plan, Dev/Test and Spot apply. Built from Microsoft&apos;s Retail Prices API and stored in {status ? WHERE[status.database] : "its own database"}, together with the written cost guide.</p>
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {status ? (
        <dl className="pricing-admin-facts">
          <dt>Current build</dt>
          <dd>{status.current ? `${status.current.services} services, ${status.current.meters.toLocaleString()} meters, built ${dateTime(status.current.finishedAt)}` : "None yet"}</dd>
          <dt>Written guide</dt>
          <dd>{status.guides} services</dd>
          {building ? (<><dt>In progress</dt><dd>Step {building.phase + 1} of {building.phases}, {building.pages} pages, {building.items.toLocaleString()} price lines read</dd></>) : null}
        </dl>
      ) : <p className="muted">Loading…</p>}
      {running || building ? (
        <div className="meter" role="progressbar" aria-label="Pricing context build" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}><i style={{ width: `${share}%` }} /></div>
      ) : null}
      <div className="btn-row">
        <button type="button" className="btn primary" disabled={running} onClick={() => void run()}>
          {running ? "Building…" : building ? "Resume build" : status?.current ? "Rebuild now" : "Build now"}
        </button>
        {running ? <button type="button" className="btn quiet" onClick={() => { stop.current = true; }}>Pause</button> : null}
      </div>
      <p className="muted">A build reads about 35 pages from Microsoft and takes a few minutes. Keep this tab open, or let the daily scheduled job finish it. The old build stays live until the new one is complete.</p>
    </section>
  );
}
