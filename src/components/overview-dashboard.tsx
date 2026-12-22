"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Customer } from "@/lib/customer-terms";
import { useDisplayFormat } from "@/lib/display-client";
import { currentCustomer, setCurrentCustomer } from "@/lib/recent";
import { useOrgTerms } from "@/lib/session-client";
import { api } from "./api";
import { UploadCostingButton } from "./upload-costing";
import styles from "./overview-costs.module.css";

type Sheet = {
  id: string;
  name: string;
  updatedAt: string;
  items: number;
  unpricedCount?: number;
  monthly: number;
  annual: number;
  upfront: number;
  tco3y: number;
  currency: string;
  region: string;
  clientId: string | null;
  clientName: string;
  projectName: string;
};

type CalculatorImport = {
  id: string;
  name: string;
  customer: string;
  project: string;
  currency: string;
  monthlyTotal: string | null;
  currentVersion: number;
  source?: "workbook" | "upload" | "ai" | "quote";
  upfrontTotal: string | null;
  updatedAt?: string;
};


const ALL = "all";
const UNASSIGNED = "unassigned";

function same(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/** A sheet belongs to a customer when it links to them, or (older sheets) names them without a link. */
export function sheetsForCustomer(sheets: Sheet[], customer: Pick<Customer, "id" | "name">): Sheet[] {
  return sheets.filter((sheet) => sheet.clientId === customer.id || (!sheet.clientId && Boolean(sheet.clientName) && same(sheet.clientName, customer.name)));
}

type Totals = { monthly: number; annual: number; upfront: number; tco3y: number; count: number };

/** Sums sheets per currency; amounts in different currencies are never added together. */
export function totalsByCurrency(sheets: Sheet[]): Map<string, Totals> {
  const out = new Map<string, Totals>();
  for (const sheet of sheets) {
    const row = out.get(sheet.currency) ?? { monthly: 0, annual: 0, upfront: 0, tco3y: 0, count: 0 };
    row.monthly += sheet.monthly;
    row.annual += sheet.annual;
    row.upfront += sheet.upfront;
    row.tco3y += sheet.tco3y;
    row.count += 1;
    out.set(sheet.currency, row);
  }
  return out;
}

type CostRow = {
  href: string;
  name: string;
  context: string;
  updated: string;
  amount: string;
  upfront?: string;
};

function CostList({ rows, empty }: { rows: CostRow[]; empty: string }) {
  const [limit, setLimit] = useState(6);
  const { dateTime } = useDisplayFormat();
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <>
      <ul className={`recent-work ${styles.list}`}>
        {rows.slice(0, limit).map(row => (
          <li key={row.href}>
            <div className={styles.name}>
              <Link href={row.href}>{row.name}</Link>
              <small>{[row.context, row.updated && dateTime(row.updated)].filter(Boolean).join(" · ")}</small>
            </div>
            <div className={styles.price}>
              <strong>{row.amount}</strong>
              {row.upfront && <small>{row.upfront} upfront</small>}
            </div>
          </li>
        ))}
      </ul>
      {limit < rows.length && <button type="button" className="text-btn" onClick={() => setLimit(n => n + 12)}>
        Show more ({rows.length - limit} remaining)
      </button>}
    </>
  );
}

export function OverviewDashboard() {
  const router = useRouter();
  const params = useSearchParams();
  const words = useOrgTerms();
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [remembered, setRemembered] = useState(ALL);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    void api<{ customers: Customer[] }>("/api/customers", { signal: ctl.signal })
      .then(data => {
        if (ctl.signal.aborted) return;
        const active = data.customers.filter(c => c.status === "active");
        const previous = currentCustomer()?.id;
        setRemembered(active.find(c => c.id === previous)?.id ?? ALL);
        setCustomers(active);
      })
      .catch((reason: Error) => { if (!ctl.signal.aborted) setError(reason.message); });
    return () => ctl.abort();
  }, [attempt]);

  const selected = params.get("customer") || remembered;
  const customer = customers?.find(c => c.id === selected);
  const invalid = selected !== ALL && selected !== UNASSIGNED && !customer;
  useEffect(() => {
    if (customers) setCurrentCustomer(customer ? { id: customer.id, name: customer.name } : null);
  }, [customers, customer]);

  return (
    <div className="page overview-page">
      <header className={`page-head ${styles.heading}`}>
        <div>
          <div className="kicker">Overview</div>
          <h1>{words.record} costs</h1>
          <p>Review uploaded prices and saved sheets separately.</p>
        </div>
        {customers && <label className={`field ${styles.picker}`}>
          <span className="field-label">{words.record}</span>
          <select className="text-input" aria-label={words.record} value={selected} onChange={event => {
            router.replace("/overview?customer=" + encodeURIComponent(event.target.value), { scroll: false });
          }}>
            <option value={ALL}>All {words.recordsLower}</option>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value={UNASSIGNED}>Unassigned</option>
            {invalid && <option value={selected} disabled>Unavailable</option>}
          </select>
        </label>}
      </header>
      {error ? <p role="alert">{error} <button className="text-btn" type="button" onClick={() => {
        setError(""); setAttempt(n => n + 1);
      }}>Retry</button></p>
        : !customers ? <p role="status">Loading costs…</p>
        : invalid ? <p role="alert">This {words.recordLower} is unavailable. Choose another from the list.</p>
        : <CustomerCosts key={selected} customer={customer} unassigned={selected === UNASSIGNED} />}
    </div>
  );
}

function CustomerCosts({ customer, unassigned }: { customer?: Customer; unassigned: boolean }) {
  const { money } = useDisplayFormat();
  const words = useOrgTerms();
  const router = useRouter();
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [imports, setImports] = useState<CalculatorImport[] | null>(null);
  const [sheetError, setSheetError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");

  // Scope both queries before their row limits. A failed request must never
  // look like a zero balance, or suppress records from the other source.
  useEffect(() => {
    const ctl = new AbortController();
    const scope = customer ? "customerId=" + encodeURIComponent(customer.id) : "";
    const options = { signal: ctl.signal };
    void api<{ sheets: Sheet[] }>("/api/sheets" + (scope ? "?" + scope : ""), options)
      .then(data => { if (!ctl.signal.aborted) setSheets(data.sheets); })
      .catch((reason: Error) => { if (!ctl.signal.aborted) setSheetError(reason.message); });
    void api<{ estimates: CalculatorImport[] }>("/api/estimates?tab=all" + (scope ? "&" + scope : ""), options)
      .then(data => { if (!ctl.signal.aborted) setImports(data.estimates); })
      .catch((reason: Error) => { if (!ctl.signal.aborted) setUploadError(reason.message); });
    return () => ctl.abort();
  }, [customer, reload]);

  function refreshLists() {
    setSheetError("");
    setUploadError("");
    setSearch("");
    setImports(null);
    setSheets(null);
    setReload(n => n + 1);
  }

  async function newSheet() {
    if (!customer || creating) return;
    setCreating(true);
    setCreateError("");
    try {
      const data = await api<{ sheet: { id: string } }>("/api/sheets", {
        method: "POST", body: JSON.stringify({ document: {
          name: customer.name + " estimate", clientId: customer.id, currency: customer.currency, defaultRegion: customer.region,
        } }),
      });
      router.push("/s/" + data.sheet.id);
    } catch (reason) {
      setCreateError(reason instanceof Error ? reason.message : "Could not create the sheet.");
      setCreating(false);
    }
  }

  const selectedSheets = customer ? sheetsForCustomer(sheets ?? [], customer)
    : (sheets ?? []).filter(sheet => !unassigned || (!sheet.clientId && !sheet.clientName.trim()));
  const selectedImports = (imports ?? []).filter(item => customer ? same(item.customer, customer.name) : !unassigned || !item.customer.trim());
  const uploads: CostRow[] = [];
  const saved: CostRow[] = [];
  const owner = (name: string) => customer ? "" : name || "Unassigned";
  const upfront = (value: string | number | null, code: string) => value != null && Number(value) > 0 ? money(value, code) : undefined;
  for (const item of selectedImports) {
    const quote = item.source === "ai" || item.source === "quote";
    const description = item.source === "ai" ? "AI quote" : quote ? "Meridian quote" : item.source === "workbook" ? "Excel" : "Upload";
    const hidden = item.monthlyTotal == null || !item.currency;
    (quote ? saved : uploads).push({
      href: "/estimates/" + item.id, name: item.name, updated: item.updatedAt ?? "",
      context: [owner(item.customer), description, "v" + item.currentVersion, item.project].filter(Boolean).join(" · "),
      amount: hidden ? "Prices hidden" : money(item.monthlyTotal, item.currency) + "/mo",
      upfront: hidden ? undefined : upfront(item.upfrontTotal, item.currency),
    });
  }
  for (const sheet of selectedSheets) {
    const missing = sheet.unpricedCount ?? 0;
    saved.push({
      href: "/s/" + sheet.id, name: sheet.name, updated: sheet.updatedAt,
      context: [owner(sheet.clientName), sheet.projectName, missing && missing < sheet.items ? missing + " unpriced" : ""].filter(Boolean).join(" · "),
      amount: !sheet.items ? "Empty sheet" : missing >= sheet.items ? "Unpriced" : money(sheet.monthly, sheet.currency) + "/mo",
      upfront: sheet.items ? upfront(sheet.upfront, sheet.currency) : undefined,
    });
  }
  saved.sort((a, b) => b.updated.localeCompare(a.updated));
  const needle = search.trim().toLowerCase();
  const visible = (rows: CostRow[]) => rows.filter(row => !needle || [row.name, row.context].some(value => value.toLowerCase().includes(needle)));
  const retry = <button className="text-btn" type="button" onClick={refreshLists}>Retry</button>;
  return (
    <>
      {(uploads.length + saved.length > 6 || search) && <input className="text-input" type="search" aria-label="Find costs and sheets"
        placeholder="Find costs and sheets" value={search} onChange={event => setSearch(event.target.value)} />}
      <section className={`card pad ${styles.section}`} aria-labelledby="upload-title">
        <div className={styles.bar}>
          <h2 id="upload-title">Uploaded costs</h2>
          <UploadCostingButton defaultCustomer={customer?.name} onSaved={refreshLists} />
        </div>
        {uploadError ? <p role="alert">Could not load uploads. {retry}</p>
          : imports === null ? <p role="status">Loading uploads…</p>
          : <CostList key={needle} rows={visible(uploads)} empty={needle ? "No matching uploads." : "No uploaded costs yet."} />}
      </section>
      <section className={`card pad ${styles.section}`} aria-labelledby="sheet-title">
        <div className={styles.bar}>
          <h2 id="sheet-title">{words.record} sheets</h2>
          {customer ? <button type="button" className="btn" disabled={creating} onClick={() => void newSheet()}>{creating ? "Creating…" : "New sheet"}</button>
            : <Link className="btn" href="/studio">New sheet</Link>}
        </div>
        {createError && <p role="alert">{createError}</p>}
        {sheetError && <p role="alert">Could not load sheets. {retry}</p>}
        {imports === null && !uploadError || sheets === null && !sheetError ? <p role="status">Loading sheets…</p>
          : <CostList key={needle} rows={visible(saved)} empty={needle ? "No matching sheets." : sheetError || uploadError ? "Some records are unavailable." : "No saved sheets yet."} />}
      </section>
      {unassigned && <p className="muted">To assign an upload, open it and choose Manage → Tag.</p>}
    </>
  );
}
