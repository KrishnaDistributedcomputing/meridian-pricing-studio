"use client";

import { useDisplayFormat } from "@/lib/display-client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { api } from "./api";
import { UploadCostingButton } from "./upload-costing";
import { useOrgTerms } from "@/lib/session-client";

type View = "all" | "active" | "archived";

type ListItem = {
  id: string;
  name: string;
  category: string;
  refreshable: boolean;
  canUploadVersion: boolean;
  workbookSnapshot: boolean;
  currentVersion: number;
  customer: string;
  businessUnit: string;
  department: string;
  currency: string;
  monthlyTotal: string | null;
  upfrontTotal: string | null;
  updatedAt: string | null;
};

const IMPORT_SORTERS: Sorters<ListItem> = {
  name: (item) => item.name,
  category: (item) => item.category || "General",
  tags: (item) => [item.customer, item.businessUnit, item.department].filter(Boolean).join(" "),
  monthly: (item) => (item.monthlyTotal == null ? null : Number(item.monthlyTotal)),
  upfront: (item) => (item.upfrontTotal == null ? null : Number(item.upfrontTotal)),
  updated: (item) => item.updatedAt,
};

const EMPTY_TAGS = { customer: "", businessUnit: "", department: "" };
const SORT_LABELS = { name: "Name", monthly: "Monthly cost", upfront: "Upfront cost", updated: "Updated", category: "Category", tags: "Tags" };

const TABS: Record<View, string> = { all: "all", active: "mine", archived: "archived" };

export function EstimatesPage() {
  const [view, setView] = useState<View>("all");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState(EMPTY_TAGS);
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const { money, dateTime } = useDisplayFormat();
  const terms = useOrgTerms();
  const [items, setItems] = useState<ListItem[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void api<{ estimates: ListItem[] }>(`/api/estimates?tab=${TABS[view]}`, { signal: controller.signal })
      .then(data => {
        if (!controller.signal.aborted) setItems(data.estimates);
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [view, revision]);

  const needle = query.trim().toLowerCase();
  const filterCount = [category, ...Object.values(tags)].filter(Boolean).length;
  const categories = [...new Set(items.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const options = (key: keyof typeof tags) => [...new Set(items.map((item) => item[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const shown = useMemo(
    () => items.filter(item =>
      (!needle || [item.name, item.customer, item.businessUnit, item.department, item.category].some(value => value?.toLowerCase().includes(needle))) &&
      (!category || item.category === category) &&
      (Object.keys(tags) as (keyof typeof tags)[]).every(key => !tags[key] || item[key] === tags[key])),
    [items, category, tags, needle],
  );
  const importTable = useTable(shown, IMPORT_SORTERS, { initial: { key: "updated", dir: "desc" }, resetKey: `${view}|${needle}|${category}|${tags.customer}|${tags.businessUnit}|${tags.department}` });
  const tagFilters: { key: keyof typeof tags; label: string }[] = [
    { key: "customer", label: terms.record },
    ...terms.tags.map((key) => ({ key, label: key === "businessUnit" ? "Business unit" : "Department" })),
  ];

  function clearFilters() {
    setQuery("");
    setCategory("");
    setTags(EMPTY_TAGS);
  }

  function chooseView(next: View) {
    clearFilters();
    setError("");
    setItems([]);
    setLoading(true);
    setView(next);
    setRevision(value => value + 1);
  }

  const sort = importTable.sort;
  return (
    <div className="page estimate-library">
      <header className="page-head">
        <div>
          <div className="kicker">Estimates</div>
          <h1>Calculator estimates</h1>
          <p>Excel exports keep their original prices. To update costs, export a new workbook from Azure Pricing Calculator and upload it as a new version.</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <Link className="btn" href="/assistant" title="Describe a workload to draft costs, an architecture and a deployment plan">Ask Meridian</Link>
          <UploadCostingButton emphasis="primary" onSaved={() => chooseView("all")} />
        </div>
      </header>
      <div className="estimate-toolbar">
        <label className="field">
          <span className="field-label">Find in this list</span>
          <input className="text-input" type="search" placeholder="Name, category or tag" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">View</span>
          <select className="text-input" aria-label="View" value={view} onChange={(event) => chooseView(event.target.value as View)}>
            <option value="all">All active</option>
            <option value="active">My active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <button type="button" className="btn" aria-expanded={filtersOpen} aria-controls="estimate-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="M2 5h16M5 10h10M8 15h4" />
          </svg>
          Filters{filterCount ? ` (${filterCount})` : ""}
        </button>
        {needle || filterCount ? <button type="button" className="text-btn" onClick={clearFilters}>Clear all</button> : null}
      </div>
      <div id="estimate-filters" hidden={!filtersOpen}>
        <div className="estimate-filters">
          <label className="field">
            <span className="field-label">Category</span>
            <select className="text-input" aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">All categories</option>
              {categories.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          {tagFilters.map(({ key, label }) => options(key).length ? (
            <label key={key} className="field">
              <span className="field-label">{label}</span>
              <select className="text-input" aria-label={label} value={tags[key]} onChange={(event) => setTags((current) => ({ ...current, [key]: event.target.value }))}>
                <option value="">All</option>
                {options(key).map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          ) : null)}
          <label className="field">
            <span className="field-label">Sort by</span>
            <select className="text-input" value={sort?.key} onChange={event => {
              const key = event.target.value;
              importTable.toggle(key, ["monthly", "upfront", "updated"].includes(key));
            }}>
              {Object.entries(SORT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {sort && <button type="button" className="btn" onClick={() => importTable.toggle(sort.key)}>
            {sort.dir === "asc" ? "↑ Ascending" : "↓ Descending"}
          </button>}
        </div>
      </div>
      {error ? <p className="warn" role="alert">{error} <button type="button" className="text-btn" onClick={() => chooseView(view)}>Retry</button></p>
        : loading ? <p className="muted" role="status">Loading estimates…</p>
        : shown.length === 0 ? <p className="muted" role="status">{needle || filterCount ? "No estimates match these filters." : "No estimates in this view."}</p> : (
        <div className="table-wrap">
          <table className="data estimate-table" aria-label="Saved estimates">
            <thead>
              <tr>
                <SortTh table={importTable} sortKey="name">Estimate</SortTh>
                <SortTh table={importTable} sortKey="monthly" numeric>Monthly cost</SortTh>
                <SortTh table={importTable} sortKey="upfront" numeric>Upfront cost</SortTh>
                <SortTh table={importTable} sortKey="updated">Updated</SortTh>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {importTable.rows.map((item) => (
                <tr key={item.id}>
                  <td className="estimate-name">
                    <Link href={`/estimates/${item.id}`}>{item.name}</Link>
                    <small>{[item.workbookSnapshot ? "Excel · v" + item.currentVersion : "", item.category || "General", item.customer, item.businessUnit, item.department].filter(Boolean).join(" · ")}</small>
                  </td>
                  <td className="num"><span>Monthly cost</span><strong>{money(item.monthlyTotal, item.currency)}</strong></td>
                  <td className="num"><span>Upfront cost</span>{money(item.upfrontTotal, item.currency)}</td>
                  <td className="estimate-updated"><span>Updated </span>{dateTime(item.updatedAt)}</td>
                  <td className="estimate-actions">
                    {item.workbookSnapshot && item.canUploadVersion ? (
                      <Link className="btn quiet" href={`/estimates/${item.id}?upload=1`}>Upload new version</Link>
                    ) : item.refreshable && !item.workbookSnapshot ? (
                      <Link className="btn quiet" href={`/estimates/${item.id}?refresh=${item.currentVersion}`}>Refresh Azure pricing</Link>
                    ) : <Link className="btn quiet" href={`/estimates/${item.id}`}>View estimate</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager table={importTable} label="imports" csv={{ filename: "azure-calculator-imports", columns: { name: "Import", category: "Category", tags: "Tags", monthly: "Monthly", upfront: "Upfront", updated: "Updated" } }} />
        </div>
      )}
    </div>
  );
}
