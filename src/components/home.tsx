"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import { formatMoney } from "@/lib/format";
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "@/lib/template-categories";
import { api } from "./api";

type SheetCard = {
  id: string;
  name: string;
  clientName: string;
  projectName: string;
  currency: string;
  region: string;
  items: number;
  monthly: number;
  annual: number;
  upfront: number;
  permission: string;
  updatedAt: string;
  teamNames?: string[];
};

type EstimateCard = {
  id: string;
  name: string;
  customer: string;
  project: string;
  currency: string;
  monthlyTotal: string | null;
  annualTotal: string | null;
  currentVersion: number;
  missingUrl: boolean;
  costingUrl: string | null;
};

type Template = { id: string; name: string; summary: string; lines: number; region: string; category: TemplateCategory };

function regionLabel(id: string): string {
  return REGIONS.find((region) => region.id === id)?.name ?? id;
}

function stamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function moneyLabel(amount: string | null, currency: string): string {
  if (amount == null || amount === "") return "—";
  const value = Number(amount);
  if (!Number.isFinite(value)) return amount;
  return formatMoney(value, currency || "USD");
}

export function Home() {
  const router = useRouter();
  const params = useSearchParams();
  const started = useRef(false);
  const [sheets, setSheets] = useState<SheetCard[]>([]);
  const [estimates, setEstimates] = useState<EstimateCard[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [category, setCategory] = useState<TemplateCategory>("ai");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Opened as "New estimate for <customer>": new sheets link to that customer and take their terms.
  const customerId = /^cus_[a-f0-9]{24}$/.test(params.get("customer") ?? "") ? (params.get("customer") as string) : "";
  const [customer, setCustomer] = useState<{ id: string; name: string; currency: string; region: string } | null>(null);
  const [revealUrl, setRevealUrl] = useState("");

  async function reload() {
    const [sheetData, templateData, estimateData] = await Promise.all([
      api<{ sheets: SheetCard[] }>("/api/sheets"),
      api<{ templates: Template[] }>("/api/templates"),
      api<{ estimates: EstimateCard[] }>("/api/estimates?tab=mine"),
    ]);
    setSheets(sheetData.sheets);
    setTemplates(templateData.templates);
    setEstimates(estimateData.estimates);
  }

  useEffect(() => {
    void reload().catch((reason: Error) => setError(reason.message));
  }, []);

  useEffect(() => {
    if (!customerId) {
      setCustomer(null);
      return;
    }
    void api<{ customer: { id: string; name: string; currency: string; region: string } }>(`/api/customers/${customerId}`)
      .then((data) => setCustomer(data.customer))
      .catch(() => setCustomer(null));
  }, [customerId]);

  useEffect(() => {
    const template = params.get("template");
    if (!template || started.current) return;
    started.current = true;
    void openTemplate(template);
  }, [params]);

  async function openTemplate(id: string) {
    setBusy(id);
    setError("");
    try {
      const data = await api<{ sheet: { id: string } }>("/api/sheets/template", {
        method: "POST",
        body: JSON.stringify({ templateId: id, currency: "USD", ...(customerId ? { clientId: customerId } : {}) }),
      });
      router.push(`/s/${data.sheet.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not price that template.");
    } finally {
      setBusy("");
    }
  }

  async function importJson(file?: File) {
    if (!file) return;
    setError("");
    try {
      const document = JSON.parse(await file.text()) as unknown;
      const data = await api<{ sheet: { id: string } }>("/api/sheets/import", { method: "POST", body: JSON.stringify({ document }) });
      router.push(`/s/${data.sheet.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That file could not be imported.");
    }
  }

  async function blank() {
    const data = await api<{ sheet: { id: string } }>("/api/sheets", {
      method: "POST",
      body: JSON.stringify({
        document: customer
          ? { name: `${customer.name} estimate`, clientId: customer.id, currency: customer.currency, defaultRegion: customer.region }
          : { name: "New what-if sheet", currency: "CAD", defaultRegion: "canadacentral" },
      }),
    });
    router.push(`/s/${data.sheet.id}`);
  }

  const featured = templates.find((template) => template.id === "enterprise-bom");
  const rest = templates.filter((template) => template.id !== "enterprise-bom");
  const shown = rest.filter((template) => template.category === category);
  const latest = sheets[0];
  const recentSheets = sheets.slice(1, 5);
  const recentEstimates = estimates.slice(0, 4);

  async function copyCosting(estimate: EstimateCard) {
    if (!estimate.costingUrl) return;
    try {
      await navigator.clipboard.writeText(estimate.costingUrl);
      setNotice("Costing URL copied");
    } catch {
      setRevealUrl(estimate.id);
      const node = document.getElementById(`costing-${estimate.id}`);
      if (node instanceof HTMLInputElement) {
        node.focus();
        node.select();
      }
    }
  }

  return (
    <div className="page studio-page">
      <header className="page-head studio-head">
        <div>
          <div className="kicker">New estimate{customer ? ` · for ${customer.name}` : ""}</div>
          <h1>{customer ? `Start an estimate for ${customer.name}` : "Start a new estimate"}</h1>
          <p className="studio-intro">
            Pick a sample architecture or a blank sheet. Either opens as a <Link href="/sheets">what-if sheet</Link>, priced live from Microsoft
            {customer ? ` in ${customer.name}'s currency and region, with their agreement terms.` : "."}
            {" "}Quote already built in Microsoft&apos;s calculator? <Link href="/estimates">Import it instead</Link>.
          </p>
        </div>
        <div className="btn-row">
          <button className="btn primary" type="button" onClick={() => void blank()}>Blank sheet</button>
          <Link className="btn quiet" href={customerId ? `/studio/calculator?customer=${customerId}` : "/studio/calculator"}>Model Azure costs</Link>
          <label className="btn quiet">
            Import JSON
            <input type="file" accept="application/json" hidden onChange={(event) => void importJson(event.target.files?.[0])} />
          </label>
          {customer ? <Link className="btn quiet" href="/studio">Not for {customer.name}</Link> : null}
        </div>
      </header>
      {error ? <p className="warn">{error}</p> : null}
      {notice ? <p className="good">{notice}</p> : null}
      <div className="studio-fit">
        <section className="card studio-feature-card">
          <div className="kicker">Ready to load</div>
          <h2>{featured?.name}</h2>
          <p className="muted clamp-2">{featured?.summary} About {featured?.lines} lines, priced live when you open it.</p>
          <button className="btn primary" type="button" disabled={busy === "enterprise-bom"} onClick={() => void openTemplate("enterprise-bom")}>
            {busy === "enterprise-bom" ? "Pricing from Microsoft…" : "Open the enterprise BOM"}
          </button>
          <div className="studio-summaries">
            <div>
              <div className="studio-kicker">
                <h3>Last what-if sheet</h3>
                <Link href="/sheets">View all</Link>
              </div>
              {latest ? (
                <>
                  <strong>{latest.name}</strong>
                  <p className="studio-meta">{regionLabel(latest.region)} · {latest.currency} · {formatMoney(latest.monthly, latest.currency)} / mo · {latest.items} {latest.items === 1 ? "line" : "lines"} · {stamp(latest.updatedAt)}</p>
                  <Link className="btn quiet" href={`/s/${latest.id}`}>Resume</Link>
                  {recentSheets.length ? <p className="studio-meta">{recentSheets.length} more recent {recentSheets.length === 1 ? "sheet" : "sheets"}</p> : null}
                </>
              ) : (
                <p className="studio-meta">No what-if sheet yet. Create one or open a workload.</p>
              )}
            </div>
            <div>
              <div className="studio-kicker">
                <h3>Calculator estimates</h3>
                <Link href="/estimates">View all</Link>
              </div>
              {recentEstimates.length ? recentEstimates.slice(0, 2).map((estimate) => (
                <div key={estimate.id} className="studio-estimate">
                  <Link href={`/estimates/${estimate.id}`}>{estimate.name} <span className="pill">v{estimate.currentVersion}</span></Link>
                  <span className="studio-meta">
                    {estimate.monthlyTotal == null ? "Prices hidden" : `${moneyLabel(estimate.monthlyTotal, estimate.currency)} / mo`}
                    {estimate.missingUrl ? " · URL missing" : ""}
                  </span>
                  {estimate.costingUrl && !estimate.missingUrl ? (
                    <button className="text-btn" type="button" onClick={() => void copyCosting(estimate)}>Copy URL</button>
                  ) : null}
                  {revealUrl === estimate.id && estimate.costingUrl ? <input id={`costing-${estimate.id}`} className="text-input" readOnly value={estimate.costingUrl} aria-label={`Costing URL for ${estimate.name}`} /> : null}
                </div>
              )) : <p className="studio-meta">No Azure exports yet. <Link href="/estimates">Upload data</Link></p>}
            </div>
          </div>
        </section>
        <section className="card studio-templates" aria-label="Workload templates">
          <h2>Workloads</h2>
          <div className="step-pills compact" role="group" aria-label="Workload category">
            {TEMPLATE_CATEGORIES.map((item) => {
              const count = rest.filter((template) => template.category === item.id).length;
              return (
                <button key={item.id} type="button" className={category === item.id ? "on" : ""} aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
                  {item.label} <span className="muted">{count}</span>
                </button>
              );
            })}
          </div>
          <div className="studio-template-grid">
            {shown.map((template) => (
              <button key={template.id} type="button" disabled={Boolean(busy)} onClick={() => void openTemplate(template.id)}>
                <strong>{busy === template.id ? "Pricing from Microsoft…" : template.name}</strong>
                <span>{template.summary}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
