"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { REGIONS, regionsByGeography } from "@/lib/azure/regions";
import { CURRENCIES } from "@/lib/pricing/types";
import { CUSTOMER_ID, type Customer } from "@/lib/customer-terms";
import { CostField } from "./cost-field";
import { useDisplayFormat, useFormatProfile } from "@/lib/display-client";
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "@/lib/template-categories";
import { api } from "./api";
import { Dialog } from "./ui";
import { AddPanel } from "./configurators";
import { EstimateWorkflow } from "./estimate-workflow";
import { describeCurrentLine } from "@/lib/describe";
import type { WorkDraft, QuoteResult } from "@/lib/azure/resolve";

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

const groups = regionsByGeography().filter(group => group.geography !== "Global");
type Account = Pick<Customer, "id" | "name" | "currency" | "region">;

export function Home() {
  const params = useSearchParams();
  return <Studio key={params.toString()} customerId={params.get("customer") ?? ""}
    templateId={params.get("template")} initialCurrency={params.get("currency")} initialRegion={params.get("region")} />;
}

function Studio({ customerId, templateId, initialCurrency, initialRegion }: {
  customerId: string; templateId: string | null; initialCurrency: string | null; initialRegion: string | null;
}) {
  const { money, dateTime, settings } = useDisplayFormat();
  const profile = useFormatProfile();
  const router = useRouter();
  const started = useRef(false);
  const [sheets, setSheets] = useState<SheetCard[]>([]);
  const [estimates, setEstimates] = useState<EstimateCard[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [category, setCategory] = useState<TemplateCategory>("ai");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Opened as "New estimate for <customer>": new sheets link to that customer and take their terms.
  const [customer, setCustomer] = useState<Account | null>(null);
  const [customerError, setCustomerError] = useState("");
  const [pickedRegion, setRegion] = useState(REGIONS.find(r => r.id !== "global" && r.id === initialRegion)?.id ?? "");
  const [pickedCurrency, setCurrency] = useState<string | undefined>(CURRENCIES.find(c => c === initialCurrency?.toUpperCase()));
  const region = customer?.region ?? pickedRegion;
  const currency = customer?.currency ?? pickedCurrency ?? settings.currency;
  const waiting = customerId ? !customer : !pickedCurrency && profile?.status === "loading";
  const blocked = waiting || !!busy;
  const [revealUrl, setRevealUrl] = useState("");
  const [picking, setPicking] = useState(false);
  const [selection, choose] = useState("");
  const [pricingError, setPricingError] = useState("");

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
    if (!customerId) return;
    const message = "This customer could not be loaded. Choose a customer or start without one.";
    if (!CUSTOMER_ID.test(customerId)) {
      setCustomerError(message);
      return;
    }
    const controller = new AbortController();
    void api<{ customer: Account }>(`/api/customers/${customerId}`, { signal: controller.signal })
      .then(({ customer }) => {
        if (controller.signal.aborted) return;
        if (customer?.id === customerId) setCustomer(customer);
        else setCustomerError(message);
      })
      .catch(() => { if (!controller.signal.aborted) setCustomerError(message); });
    return () => controller.abort();
  }, [customerId]);

  useEffect(() => {
    if (!templateId || waiting || started.current) return;
    started.current = true;
    void openTemplate(templateId);
  }, [templateId, waiting]);

  async function openTemplate(id: string, diagram = false) {
    if (blocked) return;
    setBusy(id);
    setError("");
    try {
      const data = await api<{ sheet: { id: string } }>("/api/sheets/template", {
        method: "POST",
        body: JSON.stringify({ templateId: id, currency, ...(region ? { region } : {}), ...(customer ? { clientId: customer.id } : {}) }),
      });
      router.push(`/s/${data.sheet.id}` + (diagram ? "?view=diagram" : ""));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not price that template.");
    } finally {
      setBusy("");
    }
  }

  async function startWithServices(drafts: WorkDraft[]) {
    if (blocked || !region || !drafts.length) return;
    setBusy("services");
    setPricingError("");
    try {
      const quote = await api<QuoteResult>("/api/prices/quote", {
        method:"POST", body:JSON.stringify({currency, drafts:drafts.map(draft=>({...draft, region:draft.region || region}))}),
      });
      if (quote.lines.length !== drafts.length || quote.lines.some(line=>line.pricedCurrency !== currency)) {
        throw new Error("We couldn’t match every selection to this currency. Check the region and try again.");
      }
      const items = quote.lines.map(describeCurrentLine);
      const document = {
        name: (customer ? customer.name + " · " : "") + items[0].serviceName + " estimate",
        ...(customer ? { clientId: customer.id } : {}),
        currency, defaultRegion:region, unitsPerUsd:quote.unitsPerUsd, fxSource:quote.fxSource, items,
      };
      const result = await api<{sheet:{id:string}}>("/api/sheets", {
        method:"POST", body:JSON.stringify({document}),
      });
      setPicking(false);
      router.push("/s/" + result.sheet.id);
    } catch (reason) {
      setPricingError(reason instanceof Error ? reason.message : "Unable to start the estimate. Review your selections.");
    } finally { setBusy(""); }
  }

  function generateDiagram(value:string) {
    const [kind, id] = value.split(":");
    if (kind === "quote" && sheets.some(sheet=>sheet.id===id)) router.push("/s/"+encodeURIComponent(id)+"?view=diagram");
    if (kind === "template" && templates.some(template=>template.id===id)) void openTemplate(id,true);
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
    if (blocked) return;
    if (!region) {
      document.getElementById("studio-region")?.focus();
      setError("Select a region to start a blank estimate.");
      return;
    }
    setBusy("blank");
    setError("");
    try {
      const document = {
        name: customer ? `${customer.name} estimate` : "New quote",
        ...(customer ? { clientId: customer.id } : {}),
        currency, defaultRegion: region,
      };
      const data = await api<{ sheet: { id: string } }>("/api/sheets", {
        method: "POST", body: JSON.stringify({ document }),
      });
      router.push(`/s/${data.sheet.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create an estimate.");
    } finally {
      setBusy("");
    }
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
          <p className="studio-intro">Start with a service or a workload. Use the same region and currency when you review prices with Microsoft.</p>
        </div>
        <div className="btn-row">
          <Link className="btn quiet" href={customerId ? `/studio/calculator?customer=${customerId}` : "/calculator"}>Open design canvas</Link>
          <label className="btn quiet">
            Import Meridian JSON
            <input type="file" accept="application/json" hidden onChange={(event) => void importJson(event.target.files?.[0])} />
          </label>
          {customer ? <Link className="btn quiet" href="/studio">Not for {customer.name}</Link> : null}
        </div>
      </header>
      <EstimateWorkflow blocked={blocked} selection={selection} choose={choose} onDiagram={generateDiagram}
        onStart={()=>{setPricingError(""); setPicking(true);}} groups={[
          { label:"Saved quotes", type:"quote", choices:sheets.filter(sheet=>sheet.items>0) },
          ...TEMPLATE_CATEGORIES.map(c=>({ label:c.label, type:"template" as const, choices:templates.filter(t=>t.category===c.id) })),
        ]} />
      <Dialog title="Choose Azure services" open={picking} onClose={()=>{if (!busy) setPicking(false);}}>
        <p>Choose your first service to start a private estimate. Add more services from the bill of materials.</p>
        <div className="btn-row">
          <label className="field">Estimate region
            <select className="text-input" disabled={!!customer || !!busy} value={region} onChange={e=>{setRegion(e.target.value);setPricingError("");}}>
              <option value="">Select an Azure region</option>
              {groups.map(g=><optgroup key={g.geography} label={g.geography}>
                {g.regions.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
              </optgroup>)}
            </select>
          </label>
          <label className="field">Estimate currency
            <select className="text-input" disabled={!!customer || !!busy} value={currency} onChange={e=>{setCurrency(e.target.value);setPricingError("");}}>
              {CURRENCIES.map(code=><option key={code}>{code}</option>)}
            </select>
          </label>
        </div>
        {pricingError && <p className="warn" role="alert">{pricingError}</p>}
        {busy === "services" && <p role="status">Checking regional prices and creating your estimate…</p>}
        {region && <AddPanel key={region+currency} region={region} currency={currency} busy={!!busy} onAdd={drafts=>void startWithServices(drafts)}/>}
      </Dialog>
      {customerId && !customer ? (
        customerError ? <p className="warn" role="alert">{customerError} <Link href="/customers">Customers</Link> · <Link href="/studio">Start without a customer</Link></p>
          : <p role="status">Loading customer pricing…</p>
      ) : (
        <div className="card pad btn-row" style={{ alignItems: "flex-start", marginBottom: 16, gap: 16 }}>
          <div style={{ flex: "1 1 260px", minWidth: 0 }}>
            <CostField id="studio-region" label="Azure region" help={customer ? "The linked customer sets the region." : "Choose the service location or use the workload’s default region."}
              example="West Europe for resources in the Netherlands.">
              <select className="text-input" value={region} disabled={!!customer || !!busy} onChange={e => { setRegion(e.target.value); setError(""); }}>
                <option value="">Use template region</option>
                {customer && !groups.some(group => group.regions.some(r => r.id === region)) && <option value={region}>{regionLabel(region)}</option>}
                {groups.map(group => <optgroup key={group.geography} label={group.geography}>
                  {group.regions.map(r => <option key={r.id} value={r.id}>{r.name}{r.access ? ` (${r.access})` : ""}</option>)}
                </optgroup>)}
              </select>
            </CostField>
          </div>
          <div style={{ flex: "1 1 210px", minWidth: 0 }}>
            <CostField label="Currency" help={customer ? "The linked customer sets the currency." : "Price new estimates in this currency. Imports retain their own prices."}
              example="EUR for a quote in euros.">
              <select className="text-input" value={currency} disabled={!!customer || !!busy} onChange={e => setCurrency(e.target.value)}>
                {CURRENCIES.map(code => <option key={code}>{code}</option>)}
              </select>
            </CostField>
          </div>
          <button className="btn primary" type="button" disabled={blocked} style={{ alignSelf: "center" }} onClick={() => void blank()}>
            {busy === "blank" ? "Creating…" : "Blank estimate"}
          </button>
        </div>
      )}
      {error ? <p className="warn" role="alert">{error}</p> : null}
      {notice ? <p className="good">{notice}</p> : null}
      <div className="studio-fit">
        <section className="card studio-feature-card">
          <div className="kicker">Ready to load</div>
          <h2>{featured?.name}</h2>
          <p className="muted clamp-2">{featured?.summary} About {featured?.lines} lines, priced live when you open it.</p>
          <button className="btn primary" type="button" disabled={blocked} onClick={() => void openTemplate("enterprise-bom")}>
            {busy === "enterprise-bom" ? "Pricing from Microsoft…" : "Open the enterprise BOM"}
          </button>
          <div className="studio-summaries">
            <div>
              <div className="studio-kicker">
                <h3>Latest quote</h3>
                <Link href="/overview">Overview</Link>
              </div>
              {latest ? (
                <>
                  <strong>{latest.name}</strong>
                  <p className="studio-meta">{regionLabel(latest.region)} · {latest.monthly > 0 ? money(latest.monthly, latest.currency) + " / mo" : "No priced total"} · {latest.items} {latest.items === 1 ? "line" : "lines"} · {dateTime(latest.updatedAt)}</p>
                  <Link className="btn quiet" href={`/s/${latest.id}`}>Resume</Link>
                  {recentSheets.length ? <p className="studio-meta">{recentSheets.length} more recent {recentSheets.length === 1 ? "quote" : "quotes"}</p> : null}
                </>
              ) : (
                <p className="studio-meta">No quote yet. Create one or open a workload.</p>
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
                    {estimate.monthlyTotal == null ? "Prices hidden" : `${money(estimate.monthlyTotal, estimate.currency || "USD")} / mo`}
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
        <section id="workloads" tabIndex={-1} className="card studio-templates" aria-label="Workload templates">
          <div className="studio-kicker">
            <h2>Workloads</h2>
            <Link href={customerId ? `/studio/calculator?design=private-app&customer=${customerId}` : "/calculator/private-app"}>Explore architecture costs ↗</Link>
          </div>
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
              <button key={template.id} type="button" disabled={blocked} onClick={() => void openTemplate(template.id)}>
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
