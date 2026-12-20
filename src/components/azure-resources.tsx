"use client";

import { useEffect, useState } from "react";
import type { DeploymentMetric, DeploymentResource, DeploymentSnapshot } from "@/lib/deployment-types";
import { api } from "./api";
import styles from "./azure-resources.module.css";

const guide = "https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/blob/main/docs/azure-resources.md";
const statuses = { ready: "Complete", partial: "Partial data", unavailable: "Unavailable", unconfigured: "Setup needed" };
const roles = {
  site: "Serves the Meridian web app and API.",
  plan: "Provides compute and memory for all apps on this plan.",
  postgres: "Stores Meridian data. Metrics cover the entire server.",
};
const hour = 3_600_000;

function utc(ms: number) {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}

function reading(metric: DeploymentMetric, value: number | null) {
  if (value === null) return "No data";
  const figure = value > 0 && value < 0.01 ? "<0.01" : value.toLocaleString("en", { maximumFractionDigits: 2 });
  return figure + (metric.unit === "percent" ? "%" : "");
}

function ExternalLinkIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M6 3H2v11h11v-4M8 2h6v6M14 2l-8 8" />
    </svg>
  );
}

function ResourceIcon({ kind }: Pick<DeploymentResource, "kind">) {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      {kind === "site" ? (
        <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18M5 6.5q7 3 14 0M5 17.5q7-3 14 0" /></>
      ) : kind === "plan" ? (
        <><rect x="3" y="4" width="18" height="6" rx="2" /><rect x="3" y="14" width="18" height="6" rx="2" /><path d="M6 7h2m-2 10h2M11 7h7m-7 10h7" /></>
      ) : (
        <><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0" /></>
      )}
    </svg>
  );
}

function Usage({ metric }: { metric: DeploymentMetric }) {
  const { label, aggregation, value, trend } = metric;
  const samples = trend.filter((v): v is number => v !== null);
  const peak = Math.max(...samples, metric.unit === "percent" ? 100 : 1);
  return (
    <div className={styles.usage}>
      <span>{label} · {aggregation}</span>
      <strong>{reading(metric, value)}</strong>
      {samples.length > 0 && (
        <svg aria-hidden="true" viewBox={`0 0 ${trend.length} 40`} preserveAspectRatio="none">
          {trend.map((v, i) => {
            if (v === null) return null;
            const height = Math.max(1, (v / peak) * 39);
            return <rect key={i} x={i} y={40 - height} height={height} width={0.85} fill="currentColor" />;
          })}
        </svg>
      )}
      <small>{samples.length} of {trend.length} hours reported</small>
    </div>
  );
}

function Resource({ resource, end }: { resource: DeploymentResource; end: number }) {
  const { kind, name, label, metrics, message, status, portalUrl } = resource;
  const facts = [
    { label: "Region", value: resource.region },
    { label: "State", value: resource.state },
    { label: "SKU", value: resource.sku },
    ...resource.details,
  ].filter((fact) => fact.value);
  return (
    <section className={`card ${styles.resource}`} aria-labelledby={kind}>
      <div className={styles.row}>
        <div className={styles.heading}>
          <ResourceIcon kind={kind} />
          <div>
            <h2 id={kind}>{label}</h2>
            {name && portalUrl && <a href={portalUrl} target="_blank" rel="noreferrer" aria-label={`Open ${name} in Azure portal`}>{name} <ExternalLinkIcon /></a>}
          </div>
        </div>
        <span className={styles.status} data-state={status}>{statuses[status]}</span>
      </div>
      <p className={styles.note}>{roles[kind]}</p>
      {facts.length > 0 && (
        <dl className={styles.facts}>
          {facts.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
      {message && <p className={styles.notice}>{message}</p>}
      {metrics.length > 0 && (
        <>
          <div className={styles.metrics}>
            {metrics.map((metric) => <Usage key={metric.label} metric={metric} />)}
          </div>
          <details className={styles.hours}>
            <summary>Hourly readings</summary>
            <div className={styles.scroll} tabIndex={0} role="region" aria-label={label + " usage"}>
              <table>
                <caption>{label} · most recent hours first</caption>
                <thead><tr><th scope="col">Hour starting (UTC)</th>{metrics.map((m) => <th key={m.label} scope="col">{m.label}</th>)}</tr></thead>
                <tbody>
                  {metrics[0].trend.map((_, index, series) => (
                    <tr key={index}>
                      <th scope="row">{utc(end - (index + 1) * hour)}</th>
                      {metrics.map((m) => <td key={m.label}>{reading(m, m.trend[series.length - 1 - index])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

export function AzureResources() {
  const [days, setDays] = useState<1 | 7>(1);
  const [refresh, setRefresh] = useState(0);
  const [snapshot, setSnapshot] = useState<DeploymentSnapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    api<DeploymentSnapshot>("/api/admin/azure-resources?days=" + days, { signal, cache: "no-store" })
      .then((result) => {
        if (!signal.aborted) setSnapshot(result);
      })
      .catch((reason) => {
        if (signal.aborted) return;
        setSnapshot(null);
        setError(reason instanceof Error ? reason.message : "Could not load Azure usage.");
      })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [days, refresh]);

  const data = snapshot?.days === days ? snapshot : null;
  const fetched = data ? Date.parse(data.fetchedAt) : 0;
  const end = Math.floor(fetched / hour) * hour;
  const configured = data?.resources.filter((r) => r.status !== "unconfigured").length ?? 0;

  return (
    <div className={`page ${styles.dashboard}`}>
      <header className="page-head">
        <div>
          <div className={styles.eyebrow}>Platform administration</div>
          <h1>Azure resources</h1>
          <p>Infrastructure and usage across all organizations on this Meridian deployment.</p>
        </div>
        <div className={styles.controls}>
          <div className={styles.period} role="group" aria-label="Usage period">
            {([1, 7] as const).map((n) => (
              <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
                {n === 1 ? "24 hours" : "7 days"}
              </button>
            ))}
          </div>
          <button type="button" className="btn" disabled={loading} onClick={() => setRefresh((v) => v + 1)}>
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" stroke="currentColor" strokeWidth="1.5" fill="none"><path d="M14 7a6 6 0 1 0-.7 4M14 2v5H9" /></svg>
            Refresh
          </button>
        </div>
      </header>
      <div role="status" className={styles.note}>
        {loading ? "Reading Azure resources…" : data && `Checked ${utc(fetched)} UTC · Results are cached for up to five minutes.`}
      </div>
      {error && <p role="alert" className={styles.notice}>{error}</p>}
      {data && (
        <>
          {configured < data.resources.length && (
            <aside className={styles.setup}>
              <h2>{configured ? "Finish connecting Azure resources" : "Connect Azure Monitor"}</h2>
              <p>Enable the web app’s managed identity, grant it Monitoring Reader on each resource and set the resource IDs in App Service.</p>
              <a href={guide} target="_blank" rel="noreferrer">View setup and verification steps <ExternalLinkIcon /></a>
            </aside>
          )}
          {configured > 0 && (
            <div className={styles.window}>
              <strong>{utc(end - days * 24 * hour)} to {utc(end)} UTC</strong>
              <div className={styles.note}>Bars show completed hours, oldest first. Totals and averages exclude missing hours. Status badges describe data coverage.</div>
            </div>
          )}
          {data.resources.map((resource) => <Resource resource={resource} end={end} key={resource.kind} />)}
        </>
      )}
    </div>
  );
}
