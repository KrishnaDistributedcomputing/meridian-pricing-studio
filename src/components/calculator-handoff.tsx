"use client";

import Link from "next/link";
import { useState } from "react";
import { regionLabel } from "@/lib/azure/regions";
import { describeCurrentLine } from "@/lib/describe";
import { toCsv } from "@/lib/format";
import { billingBasis } from "@/lib/pricing/basis";
import {
  clampEa, componentModel, componentOnly, componentUsage, isFabricAssumption,
  pickBook, wantsHybridBenefit, type costSheet,
} from "@/lib/pricing/engine";
import {
  MODEL_LABEL, SUPPORT_LABEL, type BomLine, type EstimateDocument,
  type PriceSet, type PricingModel, type RiBilling,
} from "@/lib/pricing/types";
import { Money } from "./ui";
import styles from "./calculator-handoff.module.css";

type Props = { doc: EstimateDocument; cost: ReturnType<typeof costSheet>; invalid: boolean; onDiagram:()=>void };

type Entry = {
  service: string;
  role: string;
  region: string;
  sku: string;
  spec: string;
  meters: string[];
  basis: string;
  scope: string;
  monthly: number | null;
  upfront: number | null;
};

function serviceMeters(line: BomLine, doc: EstimateDocument) {
  const hybrid = wantsHybridBenefit(doc.hybridBenefit, line.hybridBenefit);
  function meter(prices: PriceSet, quantity: number, hours: number, model: PricingModel, billing: RiBilling, follow: boolean) {
    const book = pickBook(prices, follow && hybrid, follow && doc.devTest, model);
    const benefit = book === prices.ahb ? "Azure Hybrid Benefit" : book === prices.devtest ? "Dev/Test" : "";
    const usage = book.unit === "hour" || book.unit === "day" ? hours + " runtime h/month"
      : book.usage != null ? book.usage + " meter units each" : "";
    return ["Qty " + quantity, usage, MODEL_LABEL[model], model.startsWith("ri-") && billing, benefit].filter(Boolean).join(" · ");
  }

  const meters: string[] = [];
  if (!componentOnly(line)) {
    meters.push(meter(line.prices, line.quantity, line.hoursPerMonth, line.model, line.riBilling, true));
  }
  for (const part of line.components) {
    const { prices, quantity } = componentUsage(line, part);
    const { model, riBilling } = componentModel(line, part);
    const title = [part.serviceName, part.label, part.spec].filter((value, i, all) => value && all.indexOf(value) === i);
    meters.push([...title, meter(prices, quantity, part.hoursPerMonth, model, riBilling, part.followParent)].join(" · "));
  }
  return meters;
}

function checklist(doc: EstimateDocument, cost: Props["cost"]): Entry[] {
  const rows: Entry[] = doc.items.map((line, index) => {
    const amount = cost.lines[index];
    const current = describeCurrentLine({ ...line, hybridBenefit: wantsHybridBenefit(doc.hybridBenefit, line.hybridBenefit) });
    const sku = [line.sku, line.draft.skuEquals, line.draft.meterName, line.draft.sku]
      .find((value): value is string => typeof value === "string" && !!value.trim()) ?? "";
    const scope = amount.unpriced
      ? line.pricedCurrency && line.pricedCurrency !== doc.currency ? "Currency mismatch · refresh prices"
        : amount.missingCompute ? "Missing compute rate · price manually" : "Missing rate or usage · price manually"
      : isFabricAssumption(line) ? "Manual budget · reconcile separately"
      : line.kind === "snapshot" || line.priceSource === "snapshot" ? "Saved amount · check manually"
      : line.priceSource === "reference" ? "Reference price · verify rate"
      : line.priceSource === "stale" ? "Older price · refresh rate"
      : !line.region || (!sku && !current.spec && !line.components.length) ? "Check region and meter manually" : "";
    return {
      service: line.serviceName, role: current.role, region: line.region ? regionLabel(line.region) : "Choose region",
      sku, spec: current.spec, meters: serviceMeters(line, doc), scope,
      basis: amount.unpriced ? "" : billingBasis(line, doc),
      monthly: amount.unpriced ? null : amount.monthly, upfront: amount.unpriced ? null : amount.upfront,
    };
  });
  if (cost.supportMonthly > 0 || cost.supportUnavailable) {
    rows.push({
      service: "Azure support", role: SUPPORT_LABEL[doc.supportPlan], region: "", sku: "", spec: "Monthly support plan",
      meters: [], basis: "", scope: cost.supportUnavailable ? "Missing exchange rate · price separately" : "Check support separately",
      monthly: cost.supportUnavailable ? null : cost.supportMonthly, upfront: null,
    });
  }
  return rows;
}

// Normalize spreadsheet whitespace before toCsv escapes formula prefixes and quotes.
function checklistCsv(rows: Entry[], currency: string, discount: number) {
  const headers = ["Line", "Service", "Role", "Region", "SKU or meter", "Configuration", "Billable components",
    "Before agreement discount", "Currency", "Planning monthly", "Planning upfront", "Review", "Agreement discount on eligible charges"];
  return toCsv([headers, ...rows.map((row, i) => [
    i + 1, row.service, row.role, row.region, row.sku, row.spec, row.meters.join(" | "), row.basis,
    currency, row.monthly ?? "", row.upfront ?? "", row.scope, discount + "%",
  ].map(cell => typeof cell === "string" ? cell.replace(/[\u0000-\u001f\u007f\u200b-\u200f\ufeff]+/g, " ").trim() : cell))]);
}

export function CalculatorHandoff({ doc, cost, invalid, onDiagram }: Props) {
  const [message, setMessage] = useState("");
  const rows = checklist(doc, cost);
  const discount = clampEa(doc.eaDiscountPct);
  const blocked = invalid || rows.length === 0;
  const priced = rows.some(row => row.monthly !== null);
  const csv = () => checklistCsv(rows, doc.currency, discount);

  async function copy() {
    try {
      await navigator.clipboard.writeText(csv());
      setMessage("Checklist copied as CSV.");
    } catch {
      setMessage("Clipboard unavailable. Download the CSV instead.");
    }
  }

  function download() {
    const blob = new Blob(["\uFEFF", csv()], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "azure-calculator-checklist.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Checklist download started.");
  }

  return (
    <section id="calculator-handoff" className={styles.panel} aria-labelledby="handoff-title">
      <header className={styles.header}>
        <div>
          <h2 id="handoff-title">Azure Pricing Calculator checklist</h2>
          <p>Set the calculator to <strong>{doc.currency}</strong>. Add each service manually and match its region, SKU and usage.
            The CSV is a checklist for reference only.</p>
        </div>
        <a className="btn primary" href="https://azure.microsoft.com/pricing/calculator/" target="_blank" rel="noopener noreferrer">
          Open Azure Pricing Calculator <span aria-hidden="true">↗</span>
        </a>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.summary}>
          <span>{cost.unpricedCount ? "Partial estimate" : "Planning estimate"}</span>
          {priced ? <strong><Money value={cost.monthly} currency={doc.currency} /> / month</strong> : <strong>Awaiting pricing</strong>}
          {cost.upfront > 0 && <strong><Money value={cost.upfront} currency={doc.currency} /> upfront</strong>}
        </div>
        <div className="btn-row">
          <button type="button" className="btn" disabled={blocked} onClick={copy}>Copy checklist</button>
          <button type="button" className="btn" disabled={blocked} onClick={download}>Download checklist CSV</button>
        </div>
      </div>
      <div role="status" className={styles.status}>{message}</div>
      {invalid && <p className={styles.warning}>Complete pricing and check any invalid inputs before exporting. These figures use the last valid values.</p>}
      {cost.unpricedCount > 0 && <p className={styles.warning}>
        {cost.unpricedCount} unpriced {cost.unpricedCount === 1 ? "item is" : "items are"} excluded from the estimate. Check the flagged entries in Azure.
      </p>}
      {discount > 0 && <p className={styles.note}>Amounts include a {discount}% agreement discount on eligible charges. The formulas show rates before this discount.</p>}
      {!rows.length && <p className={styles.note}>Add services to your estimate to build a checklist.</p>}
      <ol className={styles.list}>
        {rows.map((row, index) => (
          <li className={styles.entry} key={doc.items[index]?.id ?? "support"} data-unpriced={row.monthly === null}>
            <span className={styles.index} aria-hidden="true">{index + 1}</span>
            <div className={styles.info}>
              <h3>{row.service}{row.sku && <span> · {row.sku}</span>}</h3>
              <p>{[row.region, row.role !== row.service && row.role].filter(Boolean).join(" · ")}</p>
              {row.scope && <strong className={styles.flag}>{row.scope}</strong>}
              {row.spec && <div>{row.spec}</div>}
              {row.meters.length > 0 && <ul className={styles.meters}>
                {row.meters.map((meter, i) => <li key={i}>{meter}</li>)}
              </ul>}
              {row.basis && <details className={styles.formula}>
                <summary>How this line is priced</summary>
                <p>{row.basis}</p>
              </details>}
            </div>
            <div className={styles.amount}>
              {row.monthly === null ? <strong>Unpriced</strong> : <>
                {row.monthly > 0 ? <strong><Money value={row.monthly} currency={doc.currency} /> / month</strong>
                  : <span>No recurring charge</span>}
                {!!row.upfront && <span><Money value={row.upfront} currency={doc.currency} /> upfront</span>}
              </>}
            </div>
          </li>
        ))}
      </ol>
      <footer className={styles.footer}>
        <p>Compare the monthly and upfront amounts in Azure. Export the Microsoft estimate as an Excel workbook, then upload it to Meridian.</p>
        <div className="btn-row">
          <Link className="btn" href="/estimates">Import calculator export</Link>
          <button className="btn primary" type="button" onClick={onDiagram} disabled={blocked}>Generate diagram</button>
        </div>
      </footer>
    </section>
  );
}
