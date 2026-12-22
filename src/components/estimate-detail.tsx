"use client";

import { CurrencyReview } from "./currency-review";
import { useDisplayFormat } from "@/lib/display-client";
import { GrowthProjection } from "./growth-projection";
import { RoiCalculator } from "./roi-calculator";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { auditActionLabel, auditOutcomeTone } from "@/lib/estimates/audit-labels";
import { createdFromLines, supportPlanFromLines, visibleServiceLines } from "@/lib/estimates/line-display";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { EstimateLineTable } from "./estimate-lines";
import { EstimateRefresh } from "./estimate-refresh";
import { EstimateComments } from "./estimate-comments";
import { Field } from "./ui";
import { CostField, CostHelpToggle } from "./cost-field";
import { columnMapPayload, LineMapper, type LineMapping } from "./line-mapper";
import { TagFields, type TagValues } from "./tag-fields";
import { useOrgTerms } from "@/lib/session-client";
import { decimalSubtract } from "@/lib/estimates/money";
import { LEARN } from "@/lib/learn-links";

type Line = {
  lineOrder: number;
  service: string;
  label: string;
  region: string;
  sku: string;
  quantity: string | null;
  term: string;
  monthlyCost: string | null;
  upfrontCost: string | null;
};

type Estimate = {
  id: string;
  name: string;
  customer: string;
  project: string;
  businessUnit: string;
  department: string;
  tags: string[];
  scenarioLabel: string;
  priceLevel: string;
  negotiated: boolean;
  status: string;
  currentVersion: number;
  role: "owner" | "editor" | "viewer";
  pricingHidden: boolean;
  workbookSnapshot: boolean;
  refreshable: boolean;
  urlState: "present" | "missing" | "hidden";
  costingUrl: string | null;
  fileAvailable: boolean;
  deletedAt: string | null;
  recoveryDeadlineAt: string | null;
  version: {
    versionNumber: number;
    uploadedAt: string | null;
    originalPricingDate: string | null;
    currency: string;
    monthlyTotal: string | null;
    annualTotal: string | null;
    upfrontTotal: string | null;
    supportPlan: string;
    agreement: string;
    changeNote: string;
    summaryOnly: boolean;
    assumptions?: Record<string, unknown> | null;
  };
  lines: Line[];
  versions: number[];
};

type Grant = {
  id: string;
  grantee_type: string;
  grantee_id: string;
  role: string;
  scope: string;
  pinned_version_number: number | null;
  can_access_url: boolean;
  can_download_file: boolean;
  can_view_negotiated_pricing: boolean;
  expires_at: string | null;
  revoked_at: string | null;
};

type Team = { id: string; name: string; myRole: string };
type AuditEvent = {
  id: string;
  event: string;
  outcome: string;
  versionNumber: number | null;
  actorId: string;
  actorName: string;
  createdAt: string;
};
const TABS = [
  ["items", "Line items"],
  ["versions", "Versions"],
  ["analysis", "Analysis"],
  ["manage", "Manage"],
] as const;
type Tab = typeof TABS[number][0];

const EVENT_SORTERS: Sorters<AuditEvent> = {
  action: (event) => auditActionLabel(event.event),
  outcome: (event) => event.outcome,
  person: (event) => event.actorName,
  version: (event) => event.versionNumber,
  when: (event) => event.createdAt,
};

type ComparisonVersion = { originalPricingDate: string | null; uploadedAt: string | null; currency: string };
type VersionComparison = {
  monthlyDelta: string | null;
  annualDelta: string | null;
  upfrontDelta: string | null;
  left: ComparisonVersion;
  right: ComparisonVersion;
  changes: { kind: string; label: string; fields: string[] }[];
};

/** Only compare amounts that both versions report in the same currency. */
type WorkbookTotals = Pick<Estimate["version"], "currency" | "monthlyTotal" | "annualTotal" | "upfrontTotal">;

function WorkbookPreview({ saved, proposed }: { saved: Estimate["version"]; proposed: WorkbookTotals }) {
  const { money } = useDisplayFormat();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const comparable = Boolean(saved.currency) && saved.currency === proposed.currency;
  return (
    <section className="stack" aria-labelledby="workbook-costs" aria-live="polite">
      <h3 id="workbook-costs" ref={heading} tabIndex={-1}>Review workbook costs</h3>
      <p className="muted small">The original file and prices stay with v{saved.versionNumber}. A dash means a figure is unavailable.</p>
      {!comparable && <p className="warn">These versions use different currencies. No difference is calculated.</p>}
      <div className="table-wrap">
        <table className="data" aria-label="Workbook cost comparison">
          <thead><tr><th>Cost</th><th className="num">v{saved.versionNumber} · {saved.currency}</th>
            <th className="num">New · {proposed.currency}</th>{comparable && <th className="num">Change</th>}</tr></thead>
          <tbody>
            {([["monthlyTotal", "Monthly"], ["annualTotal", "Annual"], ["upfrontTotal", "Upfront"]] as const).map(([key, label]) => {
              const before = saved[key];
              const after = proposed[key];
              return (
                <tr key={key}>
                  <td>{label}</td>
                  <td className="num">{before == null ? "—" : money(before, saved.currency)}</td>
                  <td className="num">{after == null ? "—" : money(after, proposed.currency)}</td>
                  {comparable && <td className="num">{before == null || after == null ? "—" : money(decimalSubtract(after, before), saved.currency)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function EstimateDetail({ id, version, refresh, upload: startUpload }: { id: string; version: string; refresh?: string; upload?: boolean }) {
  const [review, setReview] = useState(Boolean(refresh));
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [auditFilter, setAuditFilter] = useState("");
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [tab, setTab] = useState<Tab>(startUpload ? "versions" : "items");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [urlDraft, setUrlDraft] = useState("");
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [comparison, setComparison] = useState<VersionComparison | null>(null);
  const [share, setShare] = useState({ granteeType: "user", username: "", teamId: "", role: "viewer", scope: "version", expiresAt: "", canAccessUrl: false, canDownloadFile: false, canViewNegotiated: false });
  const [transfer, setTransfer] = useState("");
  const [upload, setUpload] = useState<{ file: File; estimateId: string; expectedVersion: number } | null>(null);
  const [mapping, setMapping] = useState<LineMapping | null>(null);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const requestPending = useRef(false);
  const [preview, setPreview] = useState<WorkbookTotals | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [versionUrl, setVersionUrl] = useState("");
  const [changeNote, setChangeNote] = useState("");
  const { confirm, dialog } = useConfirm();
  const display = useDisplayFormat();
  const terms = useOrgTerms();
  const [tagDraft, setTagDraft] = useState<TagValues | null>(null);

  async function saveTags() {
    if (!tagDraft) return;
    setError("");
    try {
      await api(`/api/estimates/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(tagDraft) });
      setTagDraft(null);
      setNotice("Tags saved.");
      await load(String(estimate?.version.versionNumber ?? ""));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the tags.");
    }
  }

  async function load(next = version) {
    const data = await api<Estimate & { ok: boolean }>(`/api/estimates/${encodeURIComponent(id)}${next ? `?v=${encodeURIComponent(next)}` : ""}`);
    setEstimate(data);
    if (review && data.workbookSnapshot) {
      setReview(false);
      setTab("versions");
    }
    setUrlDraft(data.costingUrl ?? "");
    setLeft(String(data.versions[0] ?? ""));
    setRight(String(data.versions[data.versions.length - 1] ?? ""));
    if (data.role === "owner") {
      const access = await api<{ grants: Grant[] }>(`/api/estimates/${encodeURIComponent(id)}/grants`);
      setGrants(access.grants);
      const teamData = await api<{ teams: Team[] }>("/api/teams");
      setTeams(teamData.teams);
    }
  }

  async function loadAudit() {
    if (loadingAudit) return;
    setLoadingAudit(true);
    try {
      const data = await api<{ events: AuditEvent[] }>(`/api/estimates/${encodeURIComponent(id)}/audit`);
      setEvents(data.events);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load the audit trail.");
    } finally {
      setLoadingAudit(false);
    }
  }

  useEffect(() => {
    void load().catch((reason: Error) => setError(reason.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, version]);

  async function copyCosting() {
    if (!estimate?.costingUrl) return;
    try {
      await navigator.clipboard.writeText(estimate.costingUrl);
      setNotice("Costing URL copied");
    } catch {
      const node = document.getElementById("costing-url-text");
      if (node instanceof HTMLInputElement) {
        node.focus();
        node.select();
      }
      setNotice("The costing link is selected. Copy it from the field.");
    }
  }

  async function copyMeridian() {
    if (!estimate) return;
    const link = `${window.location.origin}/estimates/${estimate.id}?v=${estimate.version.versionNumber}`;
    await navigator.clipboard.writeText(link);
    setNotice("Meridian link copied");
  }

  async function saveUrl(event: FormEvent) {
    event.preventDefault();
    if (!estimate) return;
    setError("");
    try {
      await api(`/api/estimates/${encodeURIComponent(id)}/url`, { method: "POST", body: JSON.stringify({ version: estimate.version.versionNumber, url: urlDraft }) });
      setNotice(urlDraft.trim() ? "Costing URL saved on this version." : "Costing URL cleared on this version.");
      await load(String(estimate.version.versionNumber));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The costing link was not saved.");
    }
  }

  async function compare(event: FormEvent) {
    event.preventDefault();
    setError("");
    setComparison(null);
    try {
      const data = await api<VersionComparison>(`/api/estimates/${encodeURIComponent(id)}/compare?a=${left}&b=${right}`);
      setComparison(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Those versions could not be compared.");
    }
  }

  async function shareAccess(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api(`/api/estimates/${encodeURIComponent(id)}/grants`, {
        method: "POST",
        body: JSON.stringify({
          granteeType: share.granteeType,
          username: share.username,
          granteeId: share.teamId,
          role: share.role,
          scope: share.role === "editor" ? "entire" : share.scope,
          pinnedVersion: estimate?.version.versionNumber,
          canAccessUrl: share.canAccessUrl,
          canDownloadFile: share.canDownloadFile,
          canViewNegotiated: share.canViewNegotiated,
          expiresAt: share.expiresAt || null,
        }),
      });
      setNotice("Access saved.");
      await load(String(estimate?.version.versionNumber ?? ""));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Access was not saved.");
    }
  }

  async function revoke(grantId: string) {
    setError("");
    try {
      const result = await api<{ teamAccessRemains: boolean }>(`/api/estimates/${encodeURIComponent(id)}/grants/${encodeURIComponent(grantId)}`, { method: "DELETE" });
      setNotice(result.teamAccessRemains ? "Direct access was revoked. A team grant still includes this person." : "Access revoked.");
      await load(String(estimate?.version.versionNumber ?? ""));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Access was not revoked.");
    }
  }

  async function act(path: string, body?: unknown) {
    setError("");
    try {
      await api(`/api/estimates/${encodeURIComponent(id)}/${path}`, { method: "POST", body: body ? JSON.stringify(body) : "{}" });
      setNotice("Saved.");
      await load(String(estimate?.version.versionNumber ?? ""));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That change was not saved.");
    }
  }

  function selectVersionFile(file?: File) {
    setPreview(null);
    if (upload || !file) {
      setVersionUrl("");
      setChangeNote("");
    }
    setMapping(null);
    setColumnMap({});
    setError("");
    setNotice("");
    setUpload(file && estimate ? { file, estimateId: id, expectedVersion: estimate.currentVersion } : null);
    if (!file) setFileKey(current => current + 1);
  }

  async function uploadVersion(action: "preview" | "save" | "copy") {
    if (!upload || upload.estimateId !== id || !estimate || requestPending.current || !canUpload) return;
    const previewing = action === "preview";
    const saveAsCopy = action === "copy";
    if (!previewing && !preview) return;
    if (upload.expectedVersion !== estimate.currentVersion) {
      setPreview(null);
      setError("A newer version was saved. Reload and compare the workbook again.");
      return;
    }
    setError("");
    setNotice("");
    if (mapping && (!columnMap.monthly || !(columnMap.service || columnMap.name || columnMap.description || columnMap.region))) {
      setError("Choose the monthly cost column and at least one column that identifies the service.");
      return;
    }
    const body = new FormData();
    body.set("file", upload.file);
    body.set("costingUrl", versionUrl);
    body.set("expectedVersion", String(upload.expectedVersion));
    body.set("changeNote", changeNote);
    body.set("saveAsCopy", String(saveAsCopy));
    body.set("negotiated", String(estimate.negotiated));
    if (mapping) body.set("columnMap", columnMapPayload(mapping, columnMap));
    requestPending.current = true;
    setUploading(true);
    setPreview(null);
    try {
      const path = previewing ? "/api/estimates/preview" : `/api/estimates/${encodeURIComponent(id)}/versions`;
      const response = await fetch(path, { method: "POST", body });
      const data = await response.json();
      if (response.ok && data.code === "mapping" && data.mode === "lines") {
        const suggested = Object.entries(data.suggested ?? {}).filter(([, value]) => Number.isInteger(value));
        setMapping({ columns: data.columns ?? [], sample: data.sample ?? [], sheets: data.sheets ?? [],
          sheet: data.sheet ?? "", headerRow: data.headerRow ?? 1 });
        setColumnMap(Object.fromEntries(suggested.map(([key, value]) => [key, String(value)])));
        setNotice("Map the revised workbook columns before saving. No version has been added.");
        return;
      }
      if (!response.ok || data.ok !== true) {
        setError(data.error || (previewing ? "The preview failed." : "The version was not saved."));
        return;
      }
      if (previewing) {
        if (data.kind !== "single" || !data.estimate) {
          setError("Choose a single Azure Pricing Calculator export for this version.");
          return;
        }
        const { currency: code, currencyFlag, monthlyTotal, annualTotal, upfrontTotal } = data.estimate;
        if (!code || monthlyTotal == null) {
          setError(currencyFlag || "The new workbook needs a currency and a monthly total.");
          return;
        }
        setPreview({ currency: code, monthlyTotal, annualTotal, upfrontTotal });
        return;
      }
      if (saveAsCopy && data.copied === true && typeof data.id === "string" && data.id) {
        window.location.href = `/estimates/${encodeURIComponent(data.id)}`;
        return;
      }
      if (saveAsCopy || data.id !== id || !Number.isSafeInteger(data.version) || data.version !== upload.expectedVersion + 1) {
        setError("Could not confirm the new version. Reload this estimate before trying again.");
        return;
      }
      selectVersionFile();
      setComparison(null);
      setNotice(`Version ${data.version} saved.`);
      await load(String(data.version)).catch(() => setError("Reload to see the saved version."));
    } catch {
      setError(previewing ? "Could not preview this workbook. Try again." : "Could not confirm the upload. Reload this estimate before trying again.");
    } finally {
      requestPending.current = false;
      setUploading(false);
    }
  }

  const filteredEvents = useMemo(() => {
    const needle = auditFilter.trim().toLowerCase();
    if (!needle) return events;
    return events.filter((event) => `${auditActionLabel(event.event)} ${event.actorName} ${event.outcome}`.toLowerCase().includes(needle));
  }, [auditFilter, events]);
  const eventTable = useTable(filteredEvents, EVENT_SORTERS, { initial: { key: "when", dir: "desc" }, resetKey: auditFilter });

  if (!estimate) {
    return <div className="page"><p className="warn">{error || "Loading estimate…"}</p></div>;
  }
  const canEdit = estimate.role !== "viewer" && estimate.status === "active";
  const current = estimate.currentVersion === estimate.version.versionNumber;
  const canUpload = canEdit && current && !estimate.pricingHidden;
  const canRefresh = canUpload && estimate.refreshable === true && !estimate.workbookSnapshot && !estimate.version.summaryOnly && estimate.lines.length > 0;
  const calculatorUrl = estimate.urlState === "present" && estimate.costingUrl ? estimate.costingUrl : LEARN.calculator.href;
  const aiQuote = estimate.tags.includes("AI quote") && !!estimate.version.assumptions?.Workload;
  const currency = estimate.version.currency || "USD";
  const money = (value: string | null) => estimate.pricingHidden ? "Hidden" : display.money(value, currency);
  const support = supportPlanFromLines(estimate.lines, estimate.version.supportPlan);
  const recovery = display.date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const meta = [estimate.customer, estimate.businessUnit, estimate.department, estimate.project, estimate.scenarioLabel, estimate.priceLevel, estimate.version.agreement].filter(Boolean).join(" · ");
  // Headline figures: fall back to what the lines and the monthly total imply when the export left them out.
  const serviceLines = visibleServiceLines(estimate.lines);
  const monthlyValue = estimate.version.monthlyTotal;
  const canAnalyze = !estimate.pricingHidden && monthlyValue != null;
  const tabs = TABS.filter(([value]) => value !== "analysis" || canAnalyze);
  const active = tab === "analysis" && !canAnalyze ? "items" : tab;
  const panel = (value: Tab) => ({
    role: "tabpanel", id: "estimate-panel-" + value, "aria-labelledby": "estimate-tab-" + value,
    hidden: active !== value, tabIndex: 0,
  });
  const annualValue = estimate.version.annualTotal ?? (monthlyValue != null && monthlyValue !== "" ? String(Number(monthlyValue) * 12) : null);
  const lineUpfront = serviceLines.map((line) => Number(line.upfrontCost ?? 0)).filter((value) => Number.isFinite(value));
  const upfrontValue = estimate.version.upfrontTotal ?? (monthlyValue != null ? String(lineUpfront.reduce((sum, value) => sum + value, 0)) : null);
  const pricingStamp = estimate.version.originalPricingDate ?? createdFromLines(estimate.lines);
  const pricingDate = display.date(pricingStamp);
  const comparisonText = comparison && !estimate.pricingHidden ? [
    `Pricing dates ${display.date(comparison.left.originalPricingDate)} → ${display.date(comparison.right.originalPricingDate)}`,
    `Uploaded ${display.dateTime(comparison.left.uploadedAt)} → ${display.dateTime(comparison.right.uploadedAt)}`,
    `Monthly ${display.money(comparison.monthlyDelta, comparison.left.currency)}`,
    `Annual ${display.money(comparison.annualDelta, comparison.left.currency)}`,
    `Upfront ${display.money(comparison.upfrontDelta, comparison.left.currency)}`,
    ...comparison.changes.map((change) => `${change.kind}: ${change.label} ${change.fields.join(", ")}`.trim()),
  ].join("\n") : "";

  return (
    <div className="page estimate-detail">
      {dialog}
      {canRefresh && review && <EstimateRefresh
        id={id} version={estimate.currentVersion} lines={estimate.lines} name={estimate.name}
        onClose={() => {
          setReview(false);
          if (refresh) window.history.replaceState(window.history.state, "", "/estimates/" + encodeURIComponent(id));
        }}
        onSaved={(next) => {
          setReview(false);
          selectVersionFile();
          setNotice("Azure pricing saved as version " + next + ". Your previous version is still available.");
          setComparison(null);
          setTab("items");
          window.history.replaceState(window.history.state, "", "/estimates/" + encodeURIComponent(id) + "?v=" + next);
          void load(String(next)).catch(() => setError("The new version is saved. Reload to view it."));
        }}
      />}
      <header className="page-head">
        <div>
          <div className="kicker"><Link href="/estimates">Calculator estimates</Link></div>
          <h1>{estimate.name}</h1>
          <p>{meta || "Saved Azure estimate"}{support ? ` · Support plan: ${support}` : ""}</p>
        </div>
        <div className="btn-row">
          {canRefresh && <button className="btn primary" type="button" disabled={uploading} onClick={() => { setNotice(""); setError(""); setReview(true); }}>Refresh Azure pricing</button>}
          {canUpload && estimate.workbookSnapshot && active !== "versions" &&
            <button className="btn primary" type="button" onClick={() => { setTab("versions"); document.getElementById("estimate-tab-versions")?.focus(); }}>Upload new version</button>}
          {(estimate.workbookSnapshot || estimate.urlState === "present") &&
            <a className="btn" href={calculatorUrl} target="_blank" rel="noopener noreferrer">{estimate.urlState === "present" ? "Open in Azure" : "Azure Pricing Calculator"}</a>}
        </div>
      </header>
      {error ? <p role="alert" className="warn">{error}</p> : null}
      {notice ? <p role="status" className="good">{notice}</p> : null}
      {estimate.status === "deleted" ? <p className="warn">Deleted. Private restore is available until {estimate.recoveryDeadlineAt ? display.dateTime(estimate.recoveryDeadlineAt) : "the recovery deadline"}.</p> : null}
      {estimate.pricingHidden ? <p className="warn">Negotiated prices are hidden for this share.</p> : null}
      <dl className="estimate-kpis">
        <div><dt>Monthly</dt><dd>{money(estimate.version.monthlyTotal)}</dd></div>
        <div><dt>Annual</dt><dd>{money(annualValue)}</dd></div>
        <div><dt>Upfront</dt><dd>{money(upfrontValue)}</dd></div>
        <div><dt>Version</dt><dd>v{estimate.version.versionNumber} of {estimate.currentVersion}</dd></div>
        <div><dt>Pricing date</dt><dd>{pricingDate}</dd></div>
      </dl>
      <div className="estimate-tabs" role="tablist" aria-label="Estimate sections">
        {tabs.map(([value, label], index) => (
          <button key={value} type="button" role="tab" id={"estimate-tab-" + value} aria-controls={"estimate-panel-" + value}
            aria-selected={active === value} tabIndex={active === value ? 0 : -1} className={active === value ? "on" : ""}
            onClick={() => setTab(value)} onKeyDown={event => {
              const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
                : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
                : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
              if (next < 0) return;
              event.preventDefault();
              setTab(tabs[next][0]);
              document.getElementById("estimate-tab-" + tabs[next][0])?.focus();
            }}>{label}</button>
        ))}
      </div>

      <div {...panel("items")}>
        <section className="card pad stack">
          <h2>Line items</h2>
          {Boolean(estimate.version.assumptions?.refresh) ? <p>{estimate.version.changeNote}</p>
            : <p className="muted">{aiQuote ? "Saved Azure OpenAI token costs." : "Imported Azure costs."} Each saved version keeps its own figures.</p>}
          {estimate.workbookSnapshot && <p className="muted">This Excel export is a snapshot. To change prices, export a new workbook from Azure Pricing Calculator.</p>}
          {canEdit && !current && !estimate.pricingHidden && <p><Link href={`/estimates/${id}`}>Open the latest version</Link> to add a new version.</p>}
          {aiQuote && !estimate.pricingHidden && <details><summary>AI workload assumptions</summary>
            <dl>{Object.entries(estimate.version.assumptions ?? {}).filter(([key]) => key !== "refresh").map(([key, value]) =>
              <div key={key}><dt className="muted">{key}</dt><dd>{String(value)}</dd></div>)}</dl>
          </details>}
          {estimate.version.summaryOnly ? <p className="muted">This version contains totals only.</p> : null}
          {typeof estimate.version.assumptions?.notes === "string" && estimate.version.assumptions.notes ? <p>{estimate.version.assumptions.notes}</p> : null}
          <EstimateLineTable lines={estimate.lines} currency={currency} monthlyTotal={estimate.pricingHidden ? null : estimate.version.monthlyTotal} upfrontTotal={estimate.pricingHidden ? null : upfrontValue} />
          <div className="costing-bar">
            <div className="btn-row">
              {estimate.urlState === "missing" ? <span className="pill warn">URL missing</span> : null}
              {estimate.urlState === "hidden" ? <span className="pill">Costing URL hidden</span> : null}
              <button className="btn" type="button" disabled={estimate.urlState !== "present"} onClick={() => void copyCosting()}>Copy costing URL</button>
            </div>
            {estimate.urlState === "present" ? <input id="costing-url-text" className="text-input" readOnly value={estimate.costingUrl ?? ""} aria-label="Azure costing URL" /> : null}
            {canEdit ? (
              <form className="btn-row" onSubmit={(event) => void saveUrl(event)}>
                <input aria-describedby="version-url-hint" className="text-input" aria-label={estimate.urlState === "missing" ? "Add URL" : "Costing URL for this version"} placeholder="Azure Pricing Calculator share link" value={urlDraft} onChange={(event) => setUrlDraft(event.target.value)} />
                <button className="btn primary" type="submit">{urlDraft.trim() ? "Save URL" : "Clear URL"}</button>
                <span id="version-url-hint" className="muted small">Paste the link from Share for this exact estimate, such as a link starting with https://azure.com/e/</span>
              </form>
            ) : null}
          </div>
        </section>
      </div>

      <div {...panel("versions")}>
        <section className="card pad stack">
          <h2>Versions</h2>
          <div className="btn-row">
            {estimate.versions.map((item) => <Link key={item} className={`btn ${item === estimate.version.versionNumber ? "primary" : ""}`} href={`/estimates/${id}?v=${item}`}>v{item}</Link>)}
          </div>
          {estimate.version.uploadedAt ? <p className="muted">Uploaded {display.dateTime(estimate.version.uploadedAt)}</p> : null}
          {estimate.version.changeNote ? <p>Change note: {estimate.version.changeNote}</p> : null}
          {estimate.versions.length > 1 && !estimate.pricingHidden && <>
            <h2>Compare versions</h2>
            <p className="muted small" id="version-comparison-help">Select a baseline first, then the revision. For example, compare v1 with v2 to see what changed after adding storage.</p>
            <form className="btn-row" onSubmit={(event) => void compare(event)}>
              <select className="text-input" value={left} onChange={(event) => setLeft(event.target.value)} aria-label="Earlier version" aria-describedby="version-comparison-help">{estimate.versions.map((item) => <option key={item} value={item}>v{item}</option>)}</select>
              <select className="text-input" value={right} onChange={(event) => setRight(event.target.value)} aria-label="Later version" aria-describedby="version-comparison-help">{estimate.versions.map((item) => <option key={item} value={item}>v{item}</option>)}</select>
              <button className="btn" type="submit">Compare</button>
            </form>
            {comparisonText ? <pre className="estimate-diff">{comparisonText}</pre> : null}
          </>}
          {canEdit && !current && !estimate.pricingHidden && <Link href={`/estimates/${id}?upload=1`}>Add a workbook to the latest version</Link>}
          {canUpload ? (
            <>
              <h2>Upload a new version</h2>
              <p>Excel exports are snapshots. Update your estimate in <a href={calculatorUrl} target="_blank" rel="noopener noreferrer">Azure Pricing Calculator</a>, export a new .xlsx file, then preview the changes here.</p>
              <fieldset data-cost-section className="stack" disabled={uploading} style={{ padding: 0, margin: 0, border: 0, minWidth: 0 }} aria-label="Revised export">
                <CostHelpToggle />
                <CostField label="Revised workbook" help="Use the updated Azure Pricing Calculator export for this estimate."
                  example="checkout-v2.xlsx">
                  <input key={fileKey} className="text-input" type="file" accept=".xlsx" disabled={uploading}
                    onChange={(event) => selectVersionFile(event.target.files?.[0])} />
                </CostField>
                {mapping && upload?.estimateId === id && <LineMapper mapping={mapping} value={columnMap} onChange={next => { setPreview(null); setColumnMap(next); }} />}
                <CostField label="Costing URL for the new version" help="Each version needs its own link. Use Share in Azure Pricing Calculator."
                  example="A shared link can start with https://azure.com/e/">
                  <input className="text-input" value={versionUrl} onChange={(event) => { setPreview(null); setVersionUrl(event.target.value); }} />
                </CostField>
                <CostField label="Change note" help="Explain why the estimate changed."
                  example="Added two VMs for the production rollout.">
                  <input className="text-input" value={changeNote} onChange={(event) => setChangeNote(event.target.value)} />
                </CostField>
                {preview && <WorkbookPreview saved={estimate.version} proposed={preview} />}
                {uploading && <p role="status">Processing workbook…</p>}
                <div className="btn-row">
                  {!preview && <button className="btn primary" type="button" disabled={upload?.estimateId !== id} onClick={() => void uploadVersion("preview")}>Preview changes</button>}
                  <button className={preview ? "btn primary" : "btn"} type="button" disabled={!preview} onClick={() => void uploadVersion("save")}>Save version</button>
                  <button className="btn" type="button" disabled={!preview} onClick={() => void uploadVersion("copy")}>Save as private copy</button>
                  {upload && <button className="btn" type="button" onClick={() => selectVersionFile()}>Cancel upload</button>}
                </div>
              </fieldset>
            </>
          ) : null}
        </section>
      </div>

      {canAnalyze && <div {...panel("analysis")}>
        <CurrencyReview from={currency} rows={[
          ["Monthly", monthlyValue], ["Annual", annualValue], ["Upfront", upfrontValue],
          ...serviceLines.flatMap((line): [string, string | null][] => [[line.service + " / month", line.monthlyCost], [line.service + " upfront", line.upfrontCost]]),
        ]} />
        <GrowthProjection monthly={Number(monthlyValue)} upfront={Number(upfrontValue) || 0} currency={currency} />
        <RoiCalculator azureMonthly={Number(monthlyValue)} azureUpfront={Number(upfrontValue) || 0} currency={currency} />
      </div>}

      <div {...panel("manage")}>
        <div className="estimate-manage stack">
          <div className="btn-row">
            {canEdit ? <button className="btn" type="button" onClick={() => setTagDraft({ customer: estimate.customer, businessUnit: estimate.businessUnit, department: estimate.department })}>Tag</button> : null}
            <button className="btn" type="button" onClick={() => void copyMeridian()}>Copy Meridian link</button>
            {!estimate.pricingHidden && (estimate.fileAvailable || estimate.version.summaryOnly) ? <a className="btn" href={`/api/estimates/${encodeURIComponent(id)}/download?v=${estimate.version.versionNumber}`}>Download</a> : null}
            {canAnalyze && estimate.status !== "deleted" &&
              <button className="btn" type="button" onClick={() => void act(`copy?v=${estimate.version.versionNumber}`)}>Copy as scenario</button>}
          </div>
          {canEdit && tagDraft ? (
            <form className="card pad stack" onSubmit={(event) => { event.preventDefault(); void saveTags(); }}>
              <TagFields terms={terms} value={tagDraft} onChange={setTagDraft} />
              <div className="btn-row">
                <button className="btn primary" type="submit">Save tags</button>
                <button className="btn quiet" type="button" onClick={() => setTagDraft(null)}>Cancel</button>
              </div>
            </form>
          ) : null}
          <details className="card pad">
            <summary>Sharing &amp; Access</summary>
            {estimate.role === "owner" && estimate.status !== "deleted" ? (
              <div className="stack">
                <h2>Share</h2>
                <form className="stack" onSubmit={(event) => void shareAccess(event)}>
                  <div className="btn-row">
                    <button type="button" className={`btn ${share.granteeType === "user" ? "primary" : ""}`} onClick={() => setShare({ ...share, granteeType: "user" })}>Person</button>
                    <button type="button" className={`btn ${share.granteeType === "team" ? "primary" : ""}`} onClick={() => setShare({ ...share, granteeType: "team" })}>Team</button>
                  </div>
                  {share.granteeType === "user" ? <Field label="Username"><input className="text-input" value={share.username} onChange={(event) => setShare({ ...share, username: event.target.value })} /></Field> : (
                    <Field label="Team">
                      <select className="text-input" value={share.teamId} onChange={(event) => setShare({ ...share, teamId: event.target.value })}>
                        <option value="">Choose a team</option>
                        {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                      </select>
                    </Field>
                  )}
                  <Field label="Role">
                    <select className="text-input" value={share.role} onChange={(event) => setShare({ ...share, role: event.target.value, scope: event.target.value === "editor" ? "entire" : share.scope })}>
                      <option value="viewer">Viewer</option>
                      <option value="editor">Editor</option>
                    </select>
                  </Field>
                  <Field label="Scope">
                    <select className="text-input" value={share.role === "editor" ? "entire" : share.scope} disabled={share.role === "editor"} onChange={(event) => setShare({ ...share, scope: event.target.value })}>
                      <option value="version">This version</option>
                      <option value="entire">Entire estimate</option>
                    </select>
                  </Field>
                  <Field label="Expiry"><input className="text-input" type="date" value={share.expiresAt} onChange={(event) => setShare({ ...share, expiresAt: event.target.value })} /></Field>
                  <label className="check-line"><input type="checkbox" checked={share.canAccessUrl} onChange={(event) => setShare({ ...share, canAccessUrl: event.target.checked })} /> Allow Azure costing URL</label>
                  <label className="check-line"><input type="checkbox" checked={share.canDownloadFile} onChange={(event) => setShare({ ...share, canDownloadFile: event.target.checked })} /> Allow original file download</label>
                  <p className="warn">Downloaded files may contain links. Revoking Meridian access cannot recall an already-copied URL or a downloaded file.</p>
                  <label className="check-line"><input type="checkbox" checked={share.canViewNegotiated} onChange={(event) => setShare({ ...share, canViewNegotiated: event.target.checked })} /> Allow negotiated pricing</label>
                  <button className="btn primary" type="submit">Share</button>
                </form>
                <h2>Manage access</h2>
                {grants.filter((grant) => !grant.revoked_at).length === 0 ? <p className="muted">No one else has access.</p> : grants.filter((grant) => !grant.revoked_at).map((grant) => (
                  <div key={grant.id} className="estimate-grant">
                    <p>{grant.grantee_type} {grant.grantee_id} · {grant.role} · {grant.scope}{grant.pinned_version_number ? ` · v${grant.pinned_version_number}` : ""}{grant.expires_at ? ` · until ${display.dateTime(grant.expires_at)}` : ""}</p>
                    <div className="btn-row">
                      <button className="btn" type="button" onClick={() => void api(`/api/estimates/${encodeURIComponent(id)}/grants/${encodeURIComponent(grant.id)}`, { method: "PATCH", body: JSON.stringify({ canAccessUrl: !grant.can_access_url }) }).then(() => load(String(estimate.version.versionNumber)))}>URL {grant.can_access_url ? "on" : "off"}</button>
                      <button className="btn" type="button" onClick={() => void api(`/api/estimates/${encodeURIComponent(id)}/grants/${encodeURIComponent(grant.id)}`, { method: "PATCH", body: JSON.stringify({ canDownloadFile: !grant.can_download_file }) }).then(() => load(String(estimate.version.versionNumber)))}>File {grant.can_download_file ? "on" : "off"}</button>
                      <button className="btn quiet" type="button" onClick={() => confirm({
                        title: "Revoke access",
                        item: `${grant.grantee_type} ${grant.grantee_id}`,
                        confirmLabel: "Revoke",
                        detail: "This grant stops immediately. A costing URL already copied, or a file already downloaded, cannot be recalled.",
                        onConfirm: () => revoke(grant.id),
                      })}>Revoke</button>
                    </div>
                  </div>
                ))}
                <h2>Transfer ownership</h2>
                <form className="btn-row" onSubmit={(event) => { event.preventDefault(); void act("transfer", { username: transfer }); }}>
                  <input className="text-input" value={transfer} onChange={(event) => setTransfer(event.target.value)} placeholder="New owner username" aria-label="New owner" />
                  <button className="btn" type="submit">Transfer ownership</button>
                </form>
                <div className="btn-row">
                  {estimate.status === "active" ? <button className="btn" type="button" onClick={() => void act("archive")}>Archive</button> : null}
                  {estimate.status === "archived" ? <button className="btn" type="button" onClick={() => void act("restore")}>Restore</button> : null}
                  <button className="btn quiet" type="button" onClick={() => confirm({
                    title: "Delete saved estimate",
                    item: estimate.name,
                    detail: `Every grant is revoked immediately. You can restore it privately until ${recovery}. After that deadline it is no longer recoverable here.`,
                    onConfirm: () => act("delete"),
                  })}>Delete</button>
                </div>
              </div>
            ) : null}
            {estimate.role === "owner" && estimate.status === "deleted" ? <button className="btn primary" type="button" onClick={() => void act("restore")}>Private restore</button> : null}
            {estimate.role !== "owner" && <p className="muted">Only the owner can share, transfer, archive, or delete this estimate.</p>}
          </details>
          <details className="card pad" onToggle={event => { if (event.currentTarget.open) setShowComments(true); }}>
            <summary>Comments</summary>
            {showComments && <EstimateComments key={estimate.version.versionNumber} estimateId={estimate.id} version={estimate.version.versionNumber} />}
          </details>
          <details className="card pad" onToggle={event => { if (event.currentTarget.open) void loadAudit(); }}>
            <summary>Audit trail</summary>
            <div className="btn-row">
              <input className="text-input" value={auditFilter} onChange={(event) => setAuditFilter(event.target.value)} placeholder="Filter actions or people" aria-label="Filter audit trail" />
              <button className="btn" type="button" disabled={loadingAudit} onClick={() => void loadAudit()}>Refresh</button>
            </div>
            {loadingAudit ? <p role="status">Loading audit trail…</p> : filteredEvents.length === 0 ? <p className="muted">No audit events match this estimate.</p> : (
              <div className="estimate-table-wrap">
                <table className="estimate-table">
                  <thead>
                    <tr>
                      <SortTh table={eventTable} sortKey="action">Action</SortTh>
                      <SortTh table={eventTable} sortKey="outcome">Outcome</SortTh>
                      <SortTh table={eventTable} sortKey="person">Person</SortTh>
                      <SortTh table={eventTable} sortKey="version" numeric>Version</SortTh>
                      <SortTh table={eventTable} sortKey="when">When</SortTh>
                    </tr>
                  </thead>
                  <tbody>
                    {eventTable.rows.map((event) => (
                      <tr key={event.id}>
                        <td>{auditActionLabel(event.event)}</td>
                        <td><span className={`outcome outcome-${auditOutcomeTone(event.outcome)}`}>{event.outcome}</span></td>
                        <td>{event.actorName}</td>
                        <td>{event.versionNumber == null ? "—" : <span className="pill">v{event.versionNumber}</span>}</td>
                        <td>{display.dateTime(event.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pager table={eventTable} label="events" />
              </div>
            )}
          </details>
        </div>
      </div>
    </div>
  );
}
