import { useState } from "react";
import Link from "next/link";
import type { CalculatorPlan } from "@/lib/calculator-builder";
import type { Comparison } from "@/lib/calculator/types";
import { PLAN_LABEL, type PlanOption } from "@/lib/commitment-plan";
import { quoteProblem, selectedScenario } from "@/lib/calculator/comparison";
import { Icon } from "./icons";
import s from "./builder.module.css";

type Props = {
  plan: CalculatorPlan;
  data: Comparison;
  edit: (index: number) => void;
  requested: PlanOption;
  download: (quote: boolean) => void;
  busy: boolean;
  downloaded: boolean;
  error: string;
};

export function Guide({ plan, data, edit, requested, download, busy, downloaded, error }: Props) {
  const [index, setIndex] = useState(0);
  const { lines, currency, name } = plan;
  const { terms } = data;
  const line = lines[index];
  const issue = quoteProblem(data, requested);
  const selected = selectedScenario(data, requested);
  const problems = data.lines.filter(({ state }) => !state.quote || state.quote.source === "stale").length;
  const pending = data.lines.some(({ state }) => !state.quote && !state.error);
  return (
    <div className={s.guideLayout}>
      <section className={s.guide}>
        <h2>Create your Azure costing sheet</h2>
        <p>Follow these steps in a second tab. Your workbook includes a copy of the instructions.</p>
        <ol>
          <li>
            <h3>Start a new estimate</h3>
            <p>Open <a href="https://azure.microsoft.com/en-us/pricing/calculator/" target="_blank" rel="noreferrer">Azure Pricing Calculator</a>.
              Name it <b>{name}</b> and select <b>{currency}</b>. Sign in to check negotiated prices if available.</p>
          </li>
          <li>
            <h3>Add each service and match its settings</h3>
            <p>{data.basis ? "Use the source line and configuration below. Each copy represents the entire exported configuration, including its original quantity." : "Search for the service below, add it to the estimate, then enter its SKU, quantity and usage."} Use the arrows to review the next service.</p>
            <article className={s.detail}>
              <div className={s.row}>
                <span>Service {index + 1} of {lines.length}</span>
                <div className={s.group}>
                  <button className="btn" aria-label="Previous service" disabled={!index} onClick={() => setIndex(index - 1)}><Icon name="back" /></button>
                  <button className="btn" aria-label="Next service" disabled={index === lines.length - 1} onClick={() => setIndex(index + 1)}><Icon name="arrow" /></button>
                </div>
              </div>
              <div aria-live="polite">
                <h3>{line.role}</h3>
                <p>{line.service} · {line.region}</p>
                <strong>{line.quantity} × {line.sku}{data.basis && " · full configuration"}</strong>
                <div className={s.chips}>
                  {line.settings.filter((item) => item.label !== "Region ID").map((item) => <span key={item.label}>{item.label} <b>{item.value}</b></span>)}
                </div>
                {line.notes && <p>{line.notes}</p>}
                {data.lines[index].state.error && <p className={s.error}>{data.lines[index].state.error}</p>}
              </div>
              <button className="btn" disabled={busy} onClick={() => edit(index)}>Edit service</button>
            </article>
          </li>
          <li><h3>Check purchasing options</h3>
            {data.basis && <p>Compare the original exports for the selected term. Confirm the monthly charge and the full upfront payment in the calculator.</p>}
            <p>Start with PAYG. Compare eligible one-year and three-year reservations and savings plans. Match the purchase choice and billing frequency you want. Count each disk, license and transfer once.</p>
            <p>{terms.customer || "Estimate"} · {terms.agreement} · {terms.discountPct}% off {terms.discountCommitments ? "PAYG and commitments" : "PAYG only"}. Avoid applying discounts twice.</p>
          </li>
          <li><h3>Confirm the costs</h3>
            <p>Record the full monthly and upfront amounts for each service in the exported Costing sheet. Enter zero only when confirmed. Check both totals, especially for upfront commitments.</p>
          </li>
          <li><h3>Save the Microsoft estimate</h3>
            <p>Use Export in Azure Pricing Calculator, then upload Microsoft’s file to <Link href="/estimates" target="_blank">Calculator estimates</Link> for version history.</p>
          </li>
        </ol>
      </section>
      <aside className={s.exportBox}>
        <Icon name="sheet" size={30} />
        <h2>{name || "Name your estimate"}</h2>
        <p>{lines.length} {lines.length === 1 ? "service" : "services"} · {currency}</p>
        <h3>{PLAN_LABEL[selected.model]}</h3>
        <p>Download a single-sheet quote in Excel with the customer name, services, quantities and estimated net prices. Private notes and discount details stay out.</p>
        <button type="button" className="btn" disabled={!!issue || busy || !name} onClick={() => download(true)}>
          <Icon name="download" />Download quote
        </button>
        {!pending && issue && <p>{issue}</p>}
        <h3>Internal workbook</h3>
        <p>Export an Excel workbook with the guide, comparisons, service prices and configuration, plus a sheet to record confirmed costs.</p>
        {pending ? <p role="status">Waiting for prices…</p> : problems > 0 && <p role="alert" className={s.error}>Check {problems} missing or stale service {problems === 1 ? "price" : "prices"} before quoting.</p>}
        <button className="btn primary" disabled={pending || busy || !name} onClick={() => download(false)}>
          <Icon name="download" />{busy ? "Creating workbook…" : "Download Excel"}
        </button>
        {error && <p role="alert" className={s.error}>{error}</p>}
        {downloaded && <p role="status">Download started. Keep this tab open until you have saved the file.</p>}
        <small>Enter these settings manually in Microsoft’s calculator. The workbook is a planning estimate.</small>
      </aside>
    </div>
  );
}
