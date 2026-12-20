"use client";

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

const TABS: Record<View, string> = { all: "all", active: "mine", archived: "archived" };

export function EstimatesPage() {
  const [view, setView] = useState<View>("all");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState({ customer: "", businessUnit: "", department: "" });
  const terms = useOrgTerms();
  const [items, setItems] = useState<ListItem[]>([]);
  const [error, setError] = useState("");

  async function reload(next = view) {
    const data = await api<{ estimates: ListItem[] }>(`/api/estimates?tab=${TABS[next]}`);
    setItems(data.estimates);
  }

  useEffect(() => {
    void reload().catch((reason: Error) => setError(reason.message));
    // The signed-in library loads once. View changes call reload directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categories = [...new Set(items.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const options = (key: keyof typeof tags) => [...new Set(items.map((item) => item[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const shown = useMemo(
    () => items.filter((item) => (!category || item.category === category) && (Object.keys(tags) as (keyof typeof tags)[]).every((key) => !tags[key] || item[key] === tags[key])),
    [items, category, tags],
  );
  const importTable = useTable(shown, IMPORT_SORTERS, { initial: { key: "updated", dir: "desc" }, resetKey: `${view}|${category}|${tags.customer}|${tags.businessUnit}|${tags.department}` });
  const tagFilters: { key: keyof typeof tags; label: string }[] = [
    { key: "customer", label: terms.record },
    ...terms.tags.map((key) => ({ key, label: key === "businessUnit" ? "Business unit" : "Department" })),
  ];

  function chooseView(next: View) {
    setView(next);
    setCategory("");
    setError("");
    void reload(next).catch((reason: Error) => setError(reason.message));
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="kicker">Estimates</div>
          <h1>Azure calculator imports</h1>
          <p>Azure Pricing Calculator exports you uploaded, each kept with its versions, original file and share link. To build and price an estimate in Meridian instead, use <Link href="/studio">New estimate</Link>; those are listed in <Link href="/sheets">Pricing sheets</Link>.</p>
        </div>
      </header>
      {error ? <p className="warn">{error}</p> : null}
      <div className="estimate-toolbar">
        <label className="field">
          <span className="field-label">View</span>
          <select className="text-input" aria-label="View" value={view} onChange={(event) => chooseView(event.target.value as View)}>
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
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
        <UploadCostingButton emphasis="primary" onSaved={() => { void reload().catch((reason: Error) => setError(reason.message)); }} />
      </div>
      {shown.length === 0 ? <p className="muted">No estimates in this view.</p> : (
        <div className="table-wrap">
          <table className="data estimate-table">
            <thead>
              <tr>
                <SortTh table={importTable} sortKey="name">Name</SortTh>
                <SortTh table={importTable} sortKey="tags">Tagged</SortTh>
                <SortTh table={importTable} sortKey="category">Category</SortTh>
                <SortTh table={importTable} sortKey="monthly" numeric>Monthly cost</SortTh>
                <SortTh table={importTable} sortKey="upfront" numeric>Upfront cost</SortTh>
                <SortTh table={importTable} sortKey="updated">Updated</SortTh>
                <th>View</th>
              </tr>
            </thead>
            <tbody>
              {importTable.rows.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td>{[item.customer, item.businessUnit, item.department].filter(Boolean).join(" · ") || <span className="muted">Not tagged</span>}</td>
                  <td>{item.category || "General"}</td>
                  <td className="num">{money(item.currency, item.monthlyTotal)}</td>
                  <td className="num">{money(item.currency, item.upfrontTotal)}</td>
                  <td>{updatedLabel(item.updatedAt)}</td>
                  <td><Link className="btn quiet" href={`/estimates/${item.id}`}>View</Link></td>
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

function money(currency: string, value: string | null): string {
  if (value == null || value === "") return "—";
  return currency ? `${currency} ${value}` : value;
}

function updatedLabel(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
