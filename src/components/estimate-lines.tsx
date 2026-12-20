"use client";

import { useDisplayFormat } from "@/lib/display-client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { catalogServiceHref } from "@/lib/azure/service-match";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import {
  columnVisibility,
  displayTotal,
  summarizeConfiguration,
  visibleServiceLines,
  type DisplayLine,
} from "@/lib/estimates/line-display";

const amount = (raw: string | null) => (raw == null || raw.trim() === "" || !Number.isFinite(Number(raw)) ? null : Number(raw));

const LINE_SORTERS: Sorters<DisplayLine> = {
  service: (line) => line.service,
  config: (line) => line.label,
  region: (line) => line.region,
  sku: (line) => line.sku,
  quantity: (line) => amount(line.quantity),
  term: (line) => line.term,
  monthly: (line) => amount(line.monthlyCost),
  upfront: (line) => amount(line.upfrontCost),
};

export function EstimateLineTable({ lines, currency, monthlyTotal, upfrontTotal }: {
  lines: DisplayLine[];
  currency: string;
  monthlyTotal: string | null;
  upfrontTotal: string | null;
}) {
  const { money } = useDisplayFormat();
  const rows = useMemo(() => visibleServiceLines(lines), [lines]);
  const columns = columnVisibility(rows);
  const span = 3 + Number(columns.sku) + Number(columns.quantity) + Number(columns.term);
  const lineTable = useTable(rows, LINE_SORTERS);
  if (rows.length === 0) return <p className="muted">No Azure service lines were in this export.</p>;
  return (
    <div className="estimate-table-wrap">
      <table className="estimate-table">
        <thead>
          <tr>
            <SortTh table={lineTable} sortKey="service">Service</SortTh>
            <SortTh table={lineTable} sortKey="config" className="config-col">Configuration</SortTh>
            <SortTh table={lineTable} sortKey="region">Region</SortTh>
            {columns.sku ? <SortTh table={lineTable} sortKey="sku">SKU</SortTh> : null}
            {columns.quantity ? <SortTh table={lineTable} sortKey="quantity" numeric>Qty</SortTh> : null}
            {columns.term ? <SortTh table={lineTable} sortKey="term">Term</SortTh> : null}
            <SortTh table={lineTable} sortKey="monthly" numeric>Monthly</SortTh>
            <SortTh table={lineTable} sortKey="upfront" numeric>Upfront</SortTh>
          </tr>
        </thead>
        <tbody>
          {lineTable.rows.map((line, index) => (
            <tr key={`${line.service}-${index}`}>
              <td>{line.service.trim() ? <Link className="service-link" href={catalogServiceHref(line.service, line.region)}>{line.service}</Link> : "—"}</td>
              <td className="config-col"><ConfigurationText text={line.label} /></td>
              <td>{line.region || "—"}</td>
              {columns.sku ? <td>{line.sku}</td> : null}
              {columns.quantity ? <td>{line.quantity ?? ""}</td> : null}
              {columns.term ? <td>{line.term}</td> : null}
              <td className="num">{money(line.monthlyCost, currency)}</td>
              <td className="num">{money(line.upfrontCost, currency)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={span}>Total</td>
            <td className="num">{displayTotal(monthlyTotal, rows.map((line) => line.monthlyCost), currency, money)}</td>
            <td className="num">{displayTotal(upfrontTotal, rows.map((line) => line.upfrontCost), currency, money)}</td>
          </tr>
        </tfoot>
      </table>
      <Pager table={lineTable} label="lines" />
    </div>
  );
}

function ConfigurationText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const view = summarizeConfiguration(text);
  if (!view.full) return <span className="muted">—</span>;
  if (!view.expandable) return <span className="config-text">{view.full}</span>;
  return (
    <div className="config-cell">
      <span className={open ? "config-full" : "config-preview"}>{open ? view.full : view.summary}</span>
      <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? "Hide details" : "Show details"}
      </button>
    </div>
  );
}
