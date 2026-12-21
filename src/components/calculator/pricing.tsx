import { CurrencyReview } from "../currency-review";
import { useDisplayFormat } from "../../lib/display-client";
import type { CalculatorLine } from "@/lib/calculator-builder";
import { PLAN_LABEL, PLAN_SHORT, type PlanOption } from "@/lib/commitment-plan";
import { formatPercent } from "@/lib/format";
import { comparisonCharge } from "@/lib/calculator/comparison";
import type { Comparison, Scenario } from "@/lib/calculator/types";
import { CostMix } from "./cost-mix";
import { Outlook } from "./outlook";
import s from "./builder.module.css";

type Props = {
  data: Comparison;
  active: PlanOption;
  onSelect: (model: PlanOption) => void;
  currency: string;
  lines: CalculatorLine[];
  edit: (index: number) => void;
  refresh: () => void;
};

function difference(scenario: Scenario, baseline: number | null, currency: string, formatMoney: ReturnType<typeof useDisplayFormat>["money"]) {
  const { saving } = scenario;
  if (saving == null || baseline == null) return "No matching term";
  if (Math.abs(saving) < .005) return "Same as PAYG";
  const pct = baseline > 0 ? ` · ${formatPercent(Math.abs(saving) / baseline)}` : "";
  return `${formatMoney(Math.abs(saving), currency)} ${saving > 0 ? "less" : "more"}${pct}`;
}

export function Pricing({ data, currency, lines, edit, refresh, active, onSelect }: Props) {
  const { money: formatMoney, dateTime } = useDisplayFormat();
  const { scenarios, terms, basis } = data;
  const baseline = scenarios[0].monthly;
  const current = scenarios.find((item) => item.model === active && item.monthly != null) ?? scenarios[0];
  const max = Math.max(0, ...scenarios.map((item) => item.monthly ?? 0));
  const low = Math.min(...scenarios.map((item) => item.monthly ?? Infinity));
  const pending = data.lines.some(({ state }) => !state.quote && !state.error);
  const amount = (value: number) => formatMoney(value, currency);
  const selected = current.model;
  return (
    <section className={s.pricing} aria-label="Purchase option comparison">
      <div className={s.row}>
        <div><h2>Compare monthly costs</h2><p>Select an option to update the charts · {currency} · {terms.discountPct}% off {terms.discountCommitments ? "PAYG and commitments" : "PAYG"}</p></div>
        {basis ? <strong>Azure Calculator · as exported{basis.applyDiscount ? " + modeled discount" : ""}</strong> : <button className="btn" disabled={pending} onClick={refresh}>Refresh prices</button>}
      </div>
      {baseline != null ? <>
        <CurrencyReview from={currency} rows={scenarios.flatMap(({model,monthly}) =>
          monthly == null ? [] : [[PLAN_SHORT[model] + " / month", monthly] as [string,number]])}/>
        <div className={s.options}>
          {scenarios.map((scenario) => {
            const { model, monthly, saving, list } = scenario;
            const best = monthly != null && monthly === low && max > low;
            return <button key={model} aria-pressed={selected === model} disabled={monthly == null}
              className={s.option} onClick={() => onSelect(model)}>
              <span className={s.plan}>{PLAN_SHORT[model]}</span>
              <strong>{monthly == null ? "Unavailable" : amount(monthly)}</strong>
              <span className={s.track}><i style={{ width: `${monthly != null && max > 0 ? 100 * monthly / max : 0}%` }} /></span>
              {model === "payg" && list != null ? <small>{basis ? `Exported ${amount(list)}` : list === monthly ? "Retail baseline" : `List ${amount(list)}`}</small> :
                <small data-saving={saving != null && saving > 0}>{basis && monthly == null ? "Add this export" : difference(scenario, baseline, currency, formatMoney)}</small>}
              {best && <span className={s.low}>Lowest monthly cost</span>}
            </button>;
          })}
        </div>
        <div className={s.insight} role="status">
          <div>
            <h3>{PLAN_LABEL[selected]}</h3>
            <p>{selected === "payg" ? "No term commitment. Use this baseline for comparison, such as a short pilot." :
              selected.startsWith("ri") ? "A reservation covers matching resources. For example, compare the cost of keeping a production VM running all year." :
              "A savings plan commits an hourly spend. For example, a steady fleet can use the benefit across different eligible VM sizes."}</p>
            <p>{basis ? `Source file · ${basis.files[selected]}` : selected === "payg" ? "Based on configured usage, quantity and licensing." :
              `Coverage · ${current.covered} of ${current.eligible} comparable charges. All other charges stay on PAYG.`}</p>
            <p>{basis ? "Before modeling" : "Retail"} {amount(current.list!)} · Agreement reduction {amount(current.list! - current.monthly!)}</p>
          </div>
          <div className={s.focusAmount}><strong>{amount(current.monthly!)}/mo</strong>
            <span>{amount(current.monthly! * (selected.endsWith("-3") ? 36 : 12))} over {selected.endsWith("-3") ? "36" : "12"} months</span>
          </div>
        </div>
        <div className={s.charts}>
          <CostMix items={data.lines.map(({ scenarios: options }, i) => ({
            id: String(i + 1), name: lines[i].role,
            value: options.find((item) => item.model === selected)?.monthly ?? options[0].monthly!,
          }))} currency={currency} />
          <Outlook key={selected} current={current} baseline={scenarios[0]} currency={currency} workbook={!!basis} />
        </div>
      </> : <div className={s.insight} role="status">{pending ? "Looking up Azure retail prices…" :
        "Some services are unpriced. Check the service details below. Full totals will appear when all prices are available."}</div>}
      <h2>Cost by service</h2>
      <div className={s.services}>
        {lines.map((line, i) => {
          const { state, scenarios: options } = data.lines[i];
          const scenario = options.find((item) => item.model === selected)!;
          const value = scenario.monthly ?? options[0].monthly;
          const quote = state.quote;
          return <article key={i} className={s.detail}>
            <div className={s.row}>
              <h3>{i + 1}. {line.role}</h3>
              <button className="btn" aria-label={`Edit line ${i + 1}`} onClick={() => edit(i)}>Edit</button>
            </div>
            <p>{line.quantity} × {line.sku} · {line.region}</p>
            {quote && value != null ? <>
              <div className={s.amount}>{amount(value)}/mo</div>
              <p>{scenario.monthly == null ? "PAYG retained · no matching term" : PLAN_SHORT[selected]}</p>
              <p className={s.source} data-stale={quote.source === "stale"}>
                {basis ? basis.files[selected] : <>{quote.source === "stale" ? "Stale rate · verify before use" : quote.source === "cache" ? "Cached retail" : "Azure retail"} · {dateTime(quote.fetchedAt)}</>}
              </p>
              <details><summary>View charges</summary>
                {quote.parts.map((part, j) => {
                  const charge = comparisonCharge(part, selected, terms);
                  return <p key={j}>{part.label} · {charge.committed ? PLAN_SHORT[selected] : "PAYG"} · {amount(charge.monthly)}</p>;
                })}
              </details>
            </> : <p role="status" className={state.error ? s.error : undefined}>{state.error || "Pricing…"}</p>}
          </article>;
        })}
      </div>
      <details className={s.assumptions}>
        <summary>How Meridian compares prices</summary>
        {basis ? <>
          <p>Each copy repeats an entire exported service line. Amounts include only the itemized services on this canvas. The source workbook can include additional support or summary charges.</p>
          <p>Commitment costs equal the exported monthly charge plus the upfront amount divided by 12 or 36 months. Missing exports stay unavailable. An enabled PAYG discount also applies to rows labeled PAYG in a commitment export. Check that source prices exclude any extra discount you apply.</p>
        </> : <>
        <p>Azure Retail Prices are estimates. Non-USD values are indicative. Check your agreement, availability and quota with Microsoft. The discount here models your assumption and never changes the saved customer.</p>
        <p>PAYG uses the configured hours. Reservations spread the published total over 12 or 36 months. Savings plans assume a fixed hourly spend for 730 hours each month. Lower usage can make a commitment more expensive. Totals assume the same monthly workload throughout the term.</p>
        <p>Bandwidth and Log Analytics lines with the same meter and region share one set of monthly tiers. Each line receives a share of the charge in proportion to usage. Check allowances used outside this estimate. Blob storage tiers apply per account.</p>
        <p>Standard SSD transactions are spread evenly across 730 hours and capped hourly per disk. Bursty workloads can cost less. For Standard HDD, enter billable transactions after any regional adjustments.</p>
        <p>Unavailable terms are never treated as zero. A mixed scenario keeps uncovered meters on PAYG. Connections are visual only. Model bandwidth separately. Check tier allowances across services, support charges, taxes, retrieval and any unlisted meters before quoting.</p>
        </>}
      </details>
    </section>
  );
}
