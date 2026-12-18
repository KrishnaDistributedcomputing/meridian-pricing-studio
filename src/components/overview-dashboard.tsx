"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { REGIONS } from "@/lib/azure/regions";
import type { Customer } from "@/lib/customer-terms";
import { formatMoney } from "@/lib/format";
import { SUPPORT_LABEL } from "@/lib/pricing/types";
import { currentCustomer, setCurrentCustomer } from "@/lib/recent";
import { api } from "./api";
import { useOrgTerms } from "@/lib/session-client";
import type { OrgTerms } from "@/lib/org-terms";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";

type Sheet = {
  id: string;
  name: string;
  updatedAt: string;
  items: number;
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
  updatedAt?: string;
};

const SHEET_SORTERS: Sorters<Sheet> = {
  name: (sheet) => sheet.name,
  lines: (sheet) => sheet.items,
  monthly: (sheet) => sheet.monthly,
  annual: (sheet) => sheet.annual,
  tco3y: (sheet) => sheet.tco3y,
  updated: (sheet) => sheet.updatedAt,
};

type PortfolioRow = { customer: Customer; count: number; totals: Map<string, Totals>; home: number; latest: string };

const PORTFOLIO_SORTERS: Sorters<PortfolioRow> = {
  name: (row) => row.customer.name,
  agreement: (row) => row.customer.agreement,
  sheets: (row) => row.count,
  monthly: (row) => (row.count ? row.home : null),
  latest: (row) => row.latest,
};

type Totals = { monthly: number; annual: number; upfront: number; tco3y: number; count: number };

const AGREEMENT_SHORT: Record<Customer["agreement"], string> = { payg: "Pay as you go", ea: "Enterprise Agreement", mca: "Microsoft Customer Agreement", csp: "Cloud Solution Provider" };
const ALL = "all";

function regionLabel(id: string): string {
  return REGIONS.find((region) => region.id === id)?.name ?? id;
}

function day(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function same(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/** A sheet belongs to a customer when it links to them, or (older sheets) names them without a link. */
export function sheetsForCustomer(sheets: Sheet[], customer: Pick<Customer, "id" | "name">): Sheet[] {
  return sheets.filter((sheet) => sheet.clientId === customer.id || (!sheet.clientId && Boolean(sheet.clientName) && same(sheet.clientName, customer.name)));
}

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

function moneyList(totals: Map<string, Totals>, pick: (row: Totals) => number): string {
  if (!totals.size) return "—";
  return [...totals.entries()].map(([currency, row]) => formatMoney(pick(row), currency)).join(" + ");
}

export function OverviewDashboard() {
  const router = useRouter();
  const params = useSearchParams();
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [imports, setImports] = useState<CalculatorImport[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remembered, setRemembered] = useState<string | null>(null);
  const words = useOrgTerms();

  useEffect(() => {
    setRemembered(currentCustomer()?.id ?? ALL);
    void Promise.all([
      api<{ customers: Customer[]; canManage: boolean }>("/api/customers"),
      api<{ sheets: Sheet[] }>("/api/sheets"),
      api<{ estimates: CalculatorImport[] }>("/api/estimates?tab=all").catch(() => ({ estimates: [] as CalculatorImport[] })),
    ])
      .then(([customerData, sheetData, importData]) => {
        setCustomers(customerData.customers.filter((customer) => customer.status === "active"));
        setCanManage(customerData.canManage);
        setSheets(sheetData.sheets);
        setImports(importData.estimates);
      })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  const requested = params.get("customer");
  const selectedId = requested ?? remembered;
  const customer = customers && selectedId && selectedId !== ALL ? customers.find((item) => item.id === selectedId) ?? null : null;

  // Keep the sidebar's "Jump back in" and the New estimate button pointed at this customer.
  useEffect(() => {
    if (!customers || !requested) return;
    if (requested === ALL) setCurrentCustomer(null);
    else if (customer) setCurrentCustomer({ id: customer.id, name: customer.name });
  }, [customers, requested, customer]);

  function choose(id: string) {
    router.replace(`/overview?customer=${encodeURIComponent(id)}`, { scroll: false });
  }

  async function newEstimate() {
    if (!customer) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<{ sheet: { id: string } }>("/api/sheets", {
        method: "POST",
        body: JSON.stringify({ document: { name: `${customer.name} estimate`, clientId: customer.id, currency: customer.currency, defaultRegion: customer.region } }),
      });
      router.push(`/s/${data.sheet.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the sheet");
      setBusy(false);
    }
  }

  const picker = customers && customers.length ? (
    <label className="field overview-picker">
      <span className="field-label">{words.record}</span>
      <select className="text-input" value={customer?.id ?? ALL} onChange={(event) => choose(event.target.value)}>
        <option value={ALL}>All {words.recordsLower}</option>
        {customers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
  ) : null;

  if (!customers) {
    return (
      <div className="page overview-page">
        <header className="page-head"><div><div className="kicker">Overview</div><h1>Overview</h1></div></header>
        {error ? <p className="warn">{error}</p> : <p className="muted">Loading your estimates…</p>}
      </div>
    );
  }

  return customer ? (
    <CustomerView
      customer={customer}
      sheets={sheetsForCustomer(sheets, customer)}
      imports={imports.filter((item) => item.customer && same(item.customer, customer.name))}
      picker={picker}
      canManage={canManage}
      busy={busy}
      error={error}
      onNewEstimate={() => void newEstimate()}
      words={words}
    />
  ) : (
    <PortfolioView customers={customers} sheets={sheets} imports={imports} picker={picker} canManage={canManage} error={error} onChoose={choose} words={words} />
  );
}

function CustomerView({
  customer,
  sheets,
  imports,
  picker,
  canManage,
  busy,
  error,
  onNewEstimate,
  words,
}: {
  words: OrgTerms;
  customer: Customer;
  sheets: Sheet[];
  imports: CalculatorImport[];
  picker: React.ReactNode;
  canManage: boolean;
  busy: boolean;
  error: string;
  onNewEstimate: () => void;
}) {
  const totals = useMemo(() => totalsByCurrency(sheets), [sheets]);
  const home = totals.get(customer.currency);
  const others = [...totals.entries()].filter(([currency]) => currency !== customer.currency);
  const ranked = useMemo(() => [...sheets].sort((left, right) => right.monthly - left.monthly), [sheets]);
  const largest = ranked.length ? Math.max(...ranked.map((sheet) => sheet.monthly), 0) : 0;
  const sheetTable = useTable(ranked, SHEET_SORTERS, { initial: { key: "monthly", dir: "desc" } });
  const terms = [
    `${AGREEMENT_SHORT[customer.agreement]}${customer.discountPct ? ` · ${customer.discountPct}% discount` : ""}`,
    `${customer.currency} · ${regionLabel(customer.region)}`,
    `${SUPPORT_LABEL[customer.supportPlan]} support`,
    customer.devTestEligible ? "Dev/Test pricing eligible" : "",
  ].filter(Boolean);

  return (
    <div className="page overview-page">
      <header className="page-head">
        <div>
          <div className="kicker">{words.record} overview</div>
          <h1>{customer.name}</h1>
          <ul className="overview-terms" aria-label="Commercial terms">
            {terms.map((term) => <li key={term}>{term}</li>)}
          </ul>
        </div>
        <div className="overview-actions">
          {picker}
          <div className="btn-row">
            <button className="btn primary" type="button" disabled={busy} onClick={onNewEstimate}>{busy ? "Creating…" : "New blank estimate"}</button>
            <Link className="btn quiet" href={`/studio?customer=${encodeURIComponent(customer.id)}`}>Start from a sample</Link>
            {canManage ? <Link className="btn quiet" href="/customers">Edit terms</Link> : null}
          </div>
        </div>
      </header>
      {error ? <p className="warn">{error}</p> : null}

      <section className="kpi-grid" aria-label={`${customer.name} totals`}>
        <div className="card kpi"><span>Monthly run rate</span><b>{formatMoney(home?.monthly ?? 0, customer.currency)}<small>/mo</small></b></div>
        <div className="card kpi"><span>Annual</span><b>{formatMoney(home?.annual ?? 0, customer.currency)}</b></div>
        <div className="card kpi"><span>3-year total cost</span><b>{formatMoney(home?.tco3y ?? 0, customer.currency)}</b></div>
        <div className="card kpi"><span>Upfront commitments</span><b>{formatMoney(home?.upfront ?? 0, customer.currency)}</b></div>
      </section>
      <p className="muted overview-note">
        Across {home?.count ?? 0} pricing {home?.count === 1 ? "sheet" : "sheets"} in {customer.currency}, after the customer&apos;s agreement terms.
        {others.length ? ` Not included: ${others.map(([currency, row]) => `${row.count} in ${currency} (${formatMoney(row.monthly, currency)}/mo)`).join(", ")}.` : ""}
      </p>

      <section className="card pad">
        <div className="section-head">
          <h2>Pricing sheets</h2>
          <Link href="/sheets">All sheets</Link>
        </div>
        {ranked.length ? (
          <div className="table-scroll">
            <table className="data overview-sheets">
              <thead>
                <tr>
                  <SortTh table={sheetTable} sortKey="name">Sheet</SortTh>
                  <SortTh table={sheetTable} sortKey="lines" numeric>Lines</SortTh>
                  <SortTh table={sheetTable} sortKey="monthly" numeric>Monthly</SortTh>
                  <SortTh table={sheetTable} sortKey="annual" numeric>Annual</SortTh>
                  <SortTh table={sheetTable} sortKey="tco3y" numeric>3-year</SortTh>
                  <SortTh table={sheetTable} sortKey="updated">Updated</SortTh>
                </tr>
              </thead>
              <tbody>
                {sheetTable.rows.map((sheet) => (
                  <tr key={sheet.id}>
                    <td>
                      <Link href={`/s/${sheet.id}`}>{sheet.name}</Link>
                      <div className="muted overview-sub">
                        {[sheet.projectName, regionLabel(sheet.region)].filter(Boolean).join(" · ")}
                        {!sheet.clientId ? <span className="pill">Not linked</span> : null}
                      </div>
                      <span className="share-bar" aria-hidden="true"><i style={{ width: `${largest > 0 ? Math.max((sheet.monthly / largest) * 100, 2) : 0}%` }} /></span>
                    </td>
                    <td className="num">{sheet.items}</td>
                    <td className="num">{formatMoney(sheet.monthly, sheet.currency)}</td>
                    <td className="num">{formatMoney(sheet.annual, sheet.currency)}</td>
                    <td className="num">{formatMoney(sheet.tco3y, sheet.currency)}</td>
                    <td>{day(sheet.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager table={sheetTable} label="sheets" />
          </div>
        ) : (
          <div className="overview-empty">
            <p>No pricing sheets for {customer.name} yet. A new estimate takes their agreement discount, currency and region automatically.</p>
            <div className="btn-row">
              <button className="btn primary" type="button" disabled={busy} onClick={onNewEstimate}>New blank estimate</button>
              <Link className="btn quiet" href={`/studio?customer=${encodeURIComponent(customer.id)}`}>Start from a sample architecture</Link>
            </div>
          </div>
        )}
        {ranked.some((sheet) => !sheet.clientId) ? (
          <p className="muted overview-note">Sheets marked “Not linked” name {customer.name} but were not linked to the customer record. Open one and choose the customer so it takes their current terms.</p>
        ) : null}
      </section>

      <section className="card pad">
        <div className="section-head">
          <h2>Azure calculator imports</h2>
          <Link href="/estimates">All imports</Link>
        </div>
        {imports.length ? (
          <ul className="overview-list">
            {imports.slice(0, 6).map((item) => (
              <li key={item.id}>
                <Link href={`/estimates/${item.id}`}>{item.name}</Link> <span className="pill">v{item.currentVersion}</span>
                <span className="muted">{[item.project, item.monthlyTotal == null ? "Prices hidden" : `${formatMoney(Number(item.monthlyTotal), item.currency || "USD")}/mo`, day(item.updatedAt)].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No Azure Pricing Calculator exports name {customer.name}. Uploads whose customer field matches appear here.</p>
        )}
      </section>

      <HowItFits words={words} />
    </div>
  );
}

function PortfolioView({
  customers,
  sheets,
  picker,
  canManage,
  error,
  onChoose,
  imports,
  words,
}: {
  imports: CalculatorImport[];
  words: OrgTerms;
  customers: Customer[];
  sheets: Sheet[];
  picker: React.ReactNode;
  canManage: boolean;
  error: string;
  onChoose: (id: string) => void;
}) {
  const rows = useMemo((): PortfolioRow[] => {
    return customers
      .map((customer) => {
        const own = sheetsForCustomer(sheets, customer);
        const totals = totalsByCurrency(own);
        const latest = own.reduce((best, sheet) => (sheet.updatedAt > best ? sheet.updatedAt : best), "");
        return { customer, count: own.length, totals, home: totals.get(customer.currency)?.monthly ?? 0, latest };
      })
      .sort((left, right) => right.home - left.home || left.customer.name.localeCompare(right.customer.name));
  }, [customers, sheets]);
  const portfolio = useTable(rows, PORTFOLIO_SORTERS, { initial: { key: "monthly", dir: "desc" } });
  const claimed = new Set(rows.flatMap((row) => sheetsForCustomer(sheets, row.customer).map((sheet) => sheet.id)));
  const unlinked = sheets.filter((sheet) => !claimed.has(sheet.id));
  const all = totalsByCurrency(sheets.filter((sheet) => claimed.has(sheet.id)));

  return (
    <div className="page overview-page">
      <header className="page-head">
        <div>
          <div className="kicker">Overview</div>
          <h1>{customers.length ? `All ${words.recordsLower}` : "Welcome to Meridian"}</h1>
          <p>{customers.length ? `Choose a ${words.recordLower} to see its costs, estimates and next steps.` : "Price Azure workloads, compare commitments and secure capacity. Start with one of these."}</p>
        </div>
        <div className="overview-actions">
          {picker}
          <div className="btn-row">
            <Link className="btn primary" href="/studio">New estimate</Link>
            {canManage && customers.length ? <Link className="btn quiet" href="/customers">Add a {words.recordLower}</Link> : null}
          </div>
        </div>
      </header>
      {error ? <p className="warn">{error}</p> : null}

      {customers.length ? (
        <>
          <section className="kpi-grid" aria-label="Portfolio totals">
            <div className="card kpi"><span>Active {words.recordsLower}</span><b>{customers.length}</b></div>
            <div className="card kpi"><span>Linked sheets</span><b>{claimed.size}</b></div>
            <div className="card kpi"><span>Monthly run rate</span><b className="kpi-text">{moneyList(all, (row) => row.monthly)}</b></div>
            <div className="card kpi"><span>Sheets without a {words.recordLower}</span><b>{unlinked.length}</b></div>
          </section>
          <section className="card pad">
            <div className="section-head"><h2>{words.records} by monthly run rate</h2></div>
            <div className="table-scroll">
              <table className="data overview-portfolio">
                <thead>
                  <tr>
                    <SortTh table={portfolio} sortKey="name">{words.record}</SortTh>
                    <SortTh table={portfolio} sortKey="agreement">Agreement</SortTh>
                    <SortTh table={portfolio} sortKey="sheets" numeric>Sheets</SortTh>
                    <SortTh table={portfolio} sortKey="monthly" numeric>Monthly run rate</SortTh>
                    <SortTh table={portfolio} sortKey="latest">Last change</SortTh>
                    <th><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {portfolio.rows.map((row) => (
                    <tr key={row.customer.id}>
                      <td><button type="button" className="text-btn" onClick={() => onChoose(row.customer.id)}>{row.customer.name}</button></td>
                      <td>{AGREEMENT_SHORT[row.customer.agreement]}{row.customer.discountPct ? ` · ${row.customer.discountPct}%` : ""}</td>
                      <td className="num">{row.count}</td>
                      <td className="num">{row.count ? moneyList(row.totals, (item) => item.monthly) : "—"}</td>
                      <td>{day(row.latest) || "—"}</td>
                      <td><button type="button" className="btn quiet" onClick={() => onChoose(row.customer.id)}>Open</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager table={portfolio} label={words.recordsLower} />
            </div>
            {unlinked.length ? (
              <p className="muted overview-note">{unlinked.length} {unlinked.length === 1 ? "sheet is" : "sheets are"} not linked to any {words.recordLower}. Open them from <Link href="/sheets">Pricing sheets</Link> and choose one in Edit details so they count here.</p>
            ) : null}
          </section>
        </>
      ) : (
        <>
          <StartGrid words={words} canManage={canManage} />
          <RecentWork sheets={sheets} imports={imports} />
        </>
      )}

      {customers.length ? <HowItFits words={words} /> : null}
    </div>
  );
}

/** First steps as large, clickable tiles. */
function StartGrid({ words, canManage }: { words: OrgTerms; canManage: boolean }) {
  const tiles = [
    canManage
      ? { href: "/customers", title: `Add a ${words.recordLower}`, text: "Agreement, discount, currency and region, set once and used by every estimate." }
      : { href: "/customers", title: `See ${words.recordsLower}`, text: `An administrator adds ${words.recordsLower} and their agreement terms.` },
    { href: "/studio", title: "New estimate", text: "Start from a sample architecture or a blank sheet, priced live from Microsoft." },
    { href: "/estimates", title: "Upload a calculator export", text: "Keep Azure Pricing Calculator exports with versions, tags and a share link." },
    { href: "/capacity", title: "Request capacity", text: "Ask for cores on a VM size and region and track approval against quota." },
  ];
  return (
    <nav className="start-grid" aria-label="Get started">
      {tiles.map((tile, index) => (
        <Link key={tile.href} href={tile.href} className="card start-tile">
          <span className="start-step" aria-hidden="true">{index + 1}</span>
          <b>{tile.title}</b>
          <span>{tile.text}</span>
        </Link>
      ))}
    </nav>
  );
}

/** The last few things touched, so returning is one click. */
function RecentWork({ sheets, imports }: { sheets: Sheet[]; imports: CalculatorImport[] }) {
  const items = [
    ...sheets.map((sheet) => ({ href: `/s/${sheet.id}`, name: sheet.name, kind: "Pricing sheet", at: sheet.updatedAt })),
    ...imports.map((item) => ({ href: `/estimates/${item.id}`, name: item.name, kind: "Azure calculator import", at: item.updatedAt ?? "" })),
  ].sort((left, right) => right.at.localeCompare(left.at)).slice(0, 6);
  if (!items.length) return null;
  return (
    <section className="card pad">
      <div className="section-head"><h2>Recent work</h2><Link href="/sheets">All pricing sheets</Link></div>
      <ul className="recent-work">
        {items.map((item) => (
          <li key={item.href}><Link href={item.href}>{item.name}</Link><span className="muted">{item.kind}{item.at ? ` · ${day(item.at)}` : ""}</span></li>
        ))}
      </ul>
    </section>
  );
}

/** One explanation of how the pieces relate, so Studio, sheets and imports are never confused. */
function HowItFits({ words }: { words: OrgTerms }) {
  return (
    <section className="card pad how-it-fits" aria-labelledby="how-it-fits">
      <h2 id="how-it-fits">How Meridian fits together</h2>
      <ol>
        <li>
          <strong><Link href="/customers">{words.records}</Link></strong>
          <span>Set each {words.recordLower}&apos;s agreement, discount, currency and region once.</span>
        </li>
        <li>
          <strong><Link href="/studio">New estimate</Link></strong>
          <span>Start from a sample architecture or a blank sheet. It opens as a pricing sheet.</span>
        </li>
        <li>
          <strong><Link href="/sheets">Pricing sheets</Link></strong>
          <span>The estimates you build here, priced live from Microsoft. Edit, share and compare commitments.</span>
        </li>
        <li>
          <strong><Link href="/estimates">Azure calculator imports</Link></strong>
          <span>Azure Pricing Calculator exports you upload and keep with versions. Use them when the quote started in Microsoft&apos;s calculator.</span>
        </li>
      </ol>
      <p className="muted">Need the capacity itself? Raise a <Link href="/capacity">capacity request</Link> for a VM size and region. Unsure how something is charged? See the <Link href="/guide">pricing guide</Link>.</p>
    </section>
  );
}
