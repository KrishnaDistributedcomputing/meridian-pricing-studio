"use client";

import Link from "next/link";
import { useState } from "react";
import { catalogServiceHref } from "@/lib/azure/service-match";
import {
  columnVisibility,
  displayTotal,
  formatEstimateAmount,
  summarizeConfiguration,
  visibleServiceLines,
  type DisplayLine,
} from "@/lib/estimates/line-display";

export function EstimateLineTable({ lines, currency, monthlyTotal, upfrontTotal }: {
  lines: DisplayLine[];
  currency: string;
  monthlyTotal: string | null;
  upfrontTotal: string | null;
}) {
  const rows = visibleServiceLines(lines);
  const columns = columnVisibility(rows);
  const span = 3 + Number(columns.sku) + Number(columns.quantity) + Number(columns.term);
  if (rows.length === 0) return <p className="muted">No Azure service lines were in this export.</p>;
  return (
    <div className="estimate-table-wrap">
      <table className="estimate-table">
        <thead>
          <tr>
            <th>Service</th>
            <th className="config-col">Configuration</th>
            <th>Region</th>
            {columns.sku ? <th>SKU</th> : null}
            {columns.quantity ? <th>Qty</th> : null}
            {columns.term ? <th>Term</th> : null}
            <th className="num">Monthly</th>
            <th className="num">Upfront</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((line, index) => (
            <tr key={`${line.service}-${index}`}>
              <td>{line.service.trim() ? <Link className="service-link" href={catalogServiceHref(line.service, line.region)}>{line.service}</Link> : "—"}</td>
              <td className="config-col"><ConfigurationText text={line.label} /></td>
              <td>{line.region || "—"}</td>
              {columns.sku ? <td>{line.sku}</td> : null}
              {columns.quantity ? <td>{line.quantity ?? ""}</td> : null}
              {columns.term ? <td>{line.term}</td> : null}
              <td className="num">{formatEstimateAmount(line.monthlyCost, currency)}</td>
              <td className="num">{formatEstimateAmount(line.upfrontCost, currency)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={span}>Total</td>
            <td className="num">{displayTotal(monthlyTotal, rows.map((line) => line.monthlyCost), currency)}</td>
            <td className="num">{displayTotal(upfrontTotal, rows.map((line) => line.upfrontCost), currency)}</td>
          </tr>
        </tfoot>
      </table>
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
