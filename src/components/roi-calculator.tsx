"use client";

import { useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { DEFAULT_ROI } from "@/lib/finops/plan";
import { ROI_APPROACH, ROI_HOSTING, type RoiChoices, type UpfrontTerm } from "@/lib/pricing/types";
import { APPROACH_COST, HOSTING_SPLIT, hostingHasRefresh, roiInputsFrom, roiProjection, typicalOneTimeCost, typicalRefreshCost } from "@/lib/roi";
import { Field } from "./ui";

const OVERLAP = [0, 1, 3, 6, 9, 12];
const OPS_SAVING = [0, 10, 20, 30, 40];
const BENEFIT = [
  { value: 0, label: "Don't count any" },
  { value: 5, label: "Small: 5% of today's cost" },
  { value: 10, label: "Medium: 10% of today's cost" },
  { value: 20, label: "Large: 20% of today's cost" },
];
const CONFIDENCE = [25, 50, 75, 100];
const DISCOUNT = [0, 5, 8, 10, 12, 15];

/** Return on investment of moving a workload to Azure, set out like a migration business case. */
export function RoiCalculator({ azureMonthly, azureUpfront = 0, terms, fixedMonthly = 0, currency, growthPct = 0, choices, onChange, readOnly = false }: {
  azureMonthly: number;
  fixedMonthly?: number;
  azureUpfront?: number;
  terms?: readonly UpfrontTerm[];
  currency: string;
  growthPct?: number;
  /** Saved choices; without them the calculator keeps its own. */
  choices?: RoiChoices;
  onChange?: (choices: RoiChoices) => void;
  readOnly?: boolean;
}) {
  const [local, setLocal] = useState<RoiChoices>(DEFAULT_ROI);
  const values = choices ?? local;
  const set = (patch: Partial<RoiChoices>) => {
    const next = { ...values, ...patch };
    if (onChange) onChange(next);
    else setLocal(next);
  };
  const display = useDisplayFormat();
  const money = (value: number) => display.money(value, currency);
  const inputs = roiInputsFrom(values);
  const result = roiProjection(azureMonthly, azureUpfront, inputs, growthPct, terms, fixedMonthly);
  const signed = (value: number) => <span className={value < 0 ? "roi-neg" : "roi-pos"}>{money(value)}</span>;
  const split = HOSTING_SPLIT[values.hosting];
  const refreshOffered = hostingHasRefresh(values.hosting);
  const five = result.years[2];
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  const select = <T extends string | number>(value: T, options: { value: T; label: string }[], onPick: (value: T) => void) => (
    <select className="text-input" disabled={readOnly} value={String(value)} onChange={(event) => onPick(options.find((option) => String(option.value) === event.target.value)!.value)}>
      {options.map((option) => <option key={String(option.value)} value={String(option.value)}>{option.label}</option>)}
    </select>
  );
  const amount = (value: number | null, typical: number, onSet: (value: number | null) => void) => (
    <span className="roi-amount">
      <input className="text-input" type="number" min={0} disabled={readOnly} value={value ?? ""} placeholder={money(typical)} onChange={(event) => onSet(event.target.value === "" ? null : Math.max(0, Number(event.target.value)))} />
      <span className="muted small">{value == null ? "Typical figure; type your own to replace it." : <button type="button" className="link-btn" disabled={readOnly} onClick={() => onSet(null)}>Use the typical figure</button>}</span>
    </span>
  );

  return (
    <section className="card pad roi-calculator" aria-labelledby="roi-title">
      <div>
        <h3 id="roi-title">Return on investment</h3>
        <p className="muted small">
          Is moving this workload to Azure worth it? Compares staying as you are with moving, over five years, against this estimate&apos;s {money(azureMonthly)} a month
          {azureUpfront > 0 ? ` and ${money(azureUpfront)} upfront` : ""}.
          {fixedMonthly > 0 && ` Includes ${money(fixedMonthly)} per month for commitments and support from the start of migration.`}
          {azureUpfront > 0 && (terms?.length
            ? " Prepaid reservations renew at each term boundary. Monthly savings include their amortized cost."
            : " This estimate counts imported upfront costs once because renewal terms are unknown.")}
          {" "}Enter today&apos;s workload costs and adjust the assumptions below.
        </p>
      </div>

      <div className="roi-steps">
        <fieldset>
          <legend><span className="roi-step">1</span> Today</legend>
          <Field label="Where it runs now">
            {select(values.hosting, ROI_HOSTING.map((value) => ({ value, label: HOSTING_SPLIT[value].label })), (hosting) => set({ hosting }))}
          </Field>
          <Field label={`What it costs a month, all in (${currency})`} hint="Hardware or hosting, datacenter, licences and support, and the staff who run it. Your finance or IT team will have this.">
            <input className="text-input" type="number" min={0} disabled={readOnly} value={values.currentMonthly || ""} placeholder="e.g. 10000" onChange={(event) => set({ currentMonthly: Math.max(0, Number(event.target.value) || 0) })} />
          </Field>
          {values.currentMonthly > 0 ? (
            <p className="muted small roi-split">
              Typical split for {split.label.toLowerCase()}: hardware {pct(split.infra)}{split.facilities ? `, datacenter ${pct(split.facilities)}` : ""}, licences {pct(split.licensing)}, staff {pct(split.ops)}.
            </p>
          ) : null}
          {refreshOffered ? (
            <Field label="Hardware refresh due" hint="A server or storage refresh that moving avoids. It counts as a saving in the year it would be paid.">
              {select(values.refreshYear, [{ value: 0, label: "None in the next 3 years" }, { value: 1, label: "Within a year" }, { value: 2, label: "In year 2" }, { value: 3, label: "In year 3" }], (refreshYear) => set({ refreshYear }))}
            </Field>
          ) : null}
          {refreshOffered && values.refreshYear > 0 ? (
            <Field label="Refresh cost" hint="Typical figure: about three years of the hardware share of today's cost.">
              {amount(values.refreshCost, typicalRefreshCost(values), (refreshCost) => set({ refreshCost }))}
            </Field>
          ) : null}
        </fieldset>

        <fieldset>
          <legend><span className="roi-step">2</span> The move</legend>
          <Field label="How you will move it" hint={APPROACH_COST[values.approach].note}>
            {select(values.approach, ROI_APPROACH.map((value) => ({ value, label: APPROACH_COST[value].label })), (approach) => set({ approach }))}
          </Field>
          <Field label="One-time move cost" hint={`Migration work, partner fees, training and testing. Typical figure: ${pct(APPROACH_COST[values.approach].share)} of a year of today's cost for this approach.`}>
            {amount(values.oneTimeCost, typicalOneTimeCost(values), (oneTimeCost) => set({ oneTimeCost }))}
          </Field>
          <Field label="Running both side by side" hint="While you move, you pay for both. Azure ramps up evenly over these months.">
            {select(values.overlapMonths, OVERLAP.map((value) => ({ value, label: value === 0 ? "No overlap" : `${value} month${value === 1 ? "" : "s"}` })), (overlapMonths) => set({ overlapMonths }))}
          </Field>
          <Field label="Staff time saved" hint="Share of today's operations staff cost no longer needed once in Azure. Most teams redeploy people rather than cut them; 10–20% is a cautious figure.">
            {select(values.opsSavingPct, OPS_SAVING.map((value) => ({ value, label: value === 0 ? "None" : `${value}% of today's staff cost` })), (opsSavingPct) => set({ opsSavingPct }))}
          </Field>
        </fieldset>

        <fieldset>
          <legend><span className="roi-step">3</span> Benefits and finance</legend>
          <Field label="Other benefits" hint="Faster releases, less downtime, new revenue. These are not savings, so they are counted apart and only in part.">
            {select(values.benefitPct, BENEFIT, (benefitPct) => set({ benefitPct }))}
          </Field>
          {values.benefitPct > 0 ? (
            <Field label="Count them at" hint="How sure you are of them. 50% is a common, cautious choice.">
              {select(values.benefitConfidencePct, CONFIDENCE.map((value) => ({ value, label: `${value}%` })), (benefitConfidencePct) => set({ benefitConfidencePct }))}
            </Field>
          ) : null}
          <Field label="Cost of capital" hint="Yearly rate used to value future money today (net present value). Ask finance; 8–10% is common.">
            {select(values.discountPct, DISCOUNT.map((value) => ({ value, label: value === 0 ? "None" : `${value}% a year` })), (discountPct) => set({ discountPct }))}
          </Field>
        </fieldset>
      </div>

      {values.currentMonthly <= 0 ? (
        <p className="roi-empty">Enter what the workload costs a month today to see the return.</p>
      ) : (
        <>
          <p className="roi-verdict">
            {result.paybackMonth == null
              ? `Moving does not pay back within five years: Azure and its running costs come to ${money(result.azureRunMonthly)} a month against ${money(result.currentMonthly)} today.`
              : `Moving pays back in ${result.paybackMonth <= 1 ? "the first month" : `${result.paybackMonth} months`} and gains ${money(five.netGain)} over five years (${money(five.npv)} in today's money).`}
          </p>
          <dl className="roi-kpis">
            <div><dt>Payback</dt><dd>{result.paybackMonth == null ? "Over 5 years" : result.paybackMonth <= 1 ? "First month" : `${result.paybackMonth} months`}</dd></div>
            <div><dt>5-year ROI</dt><dd>{five.roiPct == null ? "—" : `${Math.round(five.roiPct)}%`}</dd></div>
            <div><dt>5-year NPV</dt><dd>{signed(five.npv)}</dd></div>
            <div><dt>Saving a month once moved</dt><dd>{signed(result.currentMonthly - result.azureRunMonthly)}</dd></div>
            <div><dt>Investment</dt><dd>{money(result.investment)}</dd></div>
          </dl>
          <div className="plan-scroll">
            <table className="sheet-table roi-table">
              <thead><tr><th scope="col">Over</th>{result.years.map((row) => <th key={row.year} scope="col" className="num">{row.year === 1 ? "1 year" : `${row.year} years`}</th>)}</tr></thead>
              <tbody>
                <tr><th scope="row">Stay as you are</th>{result.years.map((row) => <td key={row.year} className="num">{money(row.stayTotal)}</td>)}</tr>
                <tr><th scope="row">Move to Azure</th>{result.years.map((row) => <td key={row.year} className="num">{money(row.moveTotal)}</td>)}</tr>
                <tr><th scope="row">Hard savings</th>{result.years.map((row) => <td key={row.year} className="num">{signed(row.hardSavings)}</td>)}</tr>
                {values.benefitPct > 0 ? <tr><th scope="row">Benefits counted</th>{result.years.map((row) => <td key={row.year} className="num">{money(row.benefits)}</td>)}</tr> : null}
                <tr className="roi-total"><th scope="row">Net gain</th>{result.years.map((row) => <td key={row.year} className="num">{signed(row.netGain)}</td>)}</tr>
                <tr><th scope="row">ROI</th>{result.years.map((row) => <td key={row.year} className="num">{row.roiPct == null ? "—" : `${Math.round(row.roiPct)}%`}</td>)}</tr>
                <tr><th scope="row">In today&apos;s money (NPV)</th>{result.years.map((row) => <td key={row.year} className="num">{signed(row.npv)}</td>)}</tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">
            If Azure costs 20% less or more than estimated, the 5-year NPV is {money(result.sensitivity.low)} to {money(result.sensitivity.high)}.
            The investment is the one-time cost, any upfront reservations, and paying for today&apos;s estate during the overlap. The typical figures are starting points for a first pass, not benchmarks; replace them with your own when you have them.
          </p>
        </>
      )}
    </section>
  );
}
