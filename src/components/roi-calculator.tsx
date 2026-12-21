"use client";

import { useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import { DEFAULT_ROI } from "@/lib/finops/plan";
import { ROI_APPROACH, ROI_HOSTING, type RoiChoices, type UpfrontTerm } from "@/lib/pricing/types";
import { APPROACH_COST, HOSTING_SPLIT, hostingHasRefresh, roiInputsFrom, roiProjection, typicalOneTimeCost, typicalRefreshCost } from "@/lib/roi";
import { CostField, CostHelpToggle } from "./cost-field";
import { budgetAmounts, PlanNumber } from "./plan-number";

const percentChoices = (options: number[]) => options.map(value => ({ value, label: value + "%" }));
const overlap = [0, 1, 3, 6, 9, 12, 18, 24].map(value => ({
  value, label: value ? value + (value === 1 ? " month" : " months") : "No overlap",
}));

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
  const amounts = budgetAmounts.map(value => ({ value, label: money(value) }));
  const optionalAmounts = (typical: number) => [
    { value: "", label: typical ? "Use example · " + money(typical) : "Calculate from current costs" }, { value: 0, label: "No charge" }, ...amounts,
  ];
  return (
    <section className="card pad roi-calculator" data-cost-section aria-labelledby="roi-title">
      <div>
        <div className="growth-head">
          <h3 id="roi-title">Return on investment</h3>
          <CostHelpToggle />
        </div>
        <p className="muted small">
          Is moving this workload to Azure worth it? Compares staying as you are with moving, over five years, against this estimate&apos;s {money(azureMonthly)} a month
          {azureUpfront > 0 ? ` and ${money(azureUpfront)} upfront` : ""}.
          {fixedMonthly > 0 && ` Includes ${money(fixedMonthly)} per month for commitments and support from the start of migration.`}
          {azureUpfront > 0 && (terms?.length
            ? " Prepaid reservations renew at each term boundary. Monthly savings include their amortized cost."
            : " This estimate counts imported upfront costs once because renewal terms are unknown.")}
          {" "}Use costs in {currency}. Presets are planning examples. Replace them with your approved figures.
        </p>
      </div>

      <div className="roi-steps">
        <fieldset>
          <legend><span className="roi-step">1</span> Today</legend>
          <CostField label="Where it runs now" help="This sets the estimated split between hardware, facilities, licences and staff."
            example="Choose colocation if you own the servers but rent rack space.">
            <select className="text-input" disabled={readOnly} value={values.hosting} onChange={event => set({ hosting: event.target.value as RoiChoices["hosting"] })}>
              {ROI_HOSTING.map(key => <option key={key} value={key}>{HOSTING_SPLIT[key].label}</option>)}
            </select>
          </CostField>
          <PlanNumber label={`What it costs a month, all in (${currency})`} disabled={readOnly}
            value={values.currentMonthly} onSet={currentMonthly => set({ currentMonthly })}
            presets={[{ value: 0, label: "Enter current costs" }, ...amounts]}
            help="Combine recurring hosting, facilities, licences, support and staff costs."
            example={`${money(7500)} for services plus ${money(2500)} for staff gives ${money(10000)} a month.`} />
          {values.currentMonthly > 0 && <p className="muted small roi-split">
            Typical split for {split.label.toLowerCase()} · hardware {pct(split.infra)}{split.facilities ? `, datacenter ${pct(split.facilities)}` : ""}, licences {pct(split.licensing)}, staff {pct(split.ops)}.
          </p>}
          {refreshOffered && <CostField label="Hardware refresh due" help="When would you replace equipment if you stayed? The model counts this avoided purchase halfway through that year."
            example="Year 2 puts the replacement in month 18.">
            <select className="text-input" value={values.refreshYear} disabled={readOnly} onChange={event => set({ refreshYear: Number(event.target.value) })}>
              <option value={0}>None in the next 3 years</option>
              <option value={1}>Within a year</option>
              <option value={2}>In year 2</option>
              <option value={3}>In year 3</option>
            </select>
          </CostField>}
          {refreshOffered && values.refreshYear > 0 && <PlanNumber label="Refresh cost" disabled={readOnly}
            value={values.refreshCost} onSet={refreshCost => set({ refreshCost })} onClear={() => set({ refreshCost: null })}
            presets={optionalAmounts(typicalRefreshCost(values))}
            help="Enter the one-time replacement quote or use 36 months of the estimated hardware cost."
            example={`A hardware share of ${money(1000)} a month gives ${money(36000)}.`} />}
        </fieldset>
        <fieldset>
          <legend><span className="roi-step">2</span> The move</legend>
          <CostField label="How you will move it" help={APPROACH_COST[values.approach].note}
            example="Rehosting a server as a VM uses a smaller example budget than redesigning its apps.">
            <select className="text-input" value={values.approach} disabled={readOnly} onChange={event => set({ approach: event.target.value as RoiChoices["approach"] })}>
              {ROI_APPROACH.map(key => <option key={key} value={key}>{APPROACH_COST[key].label}</option>)}
            </select>
          </CostField>
          <PlanNumber label="One-time move cost" disabled={readOnly}
            value={values.oneTimeCost} onSet={oneTimeCost => set({ oneTimeCost })} onClear={() => set({ oneTimeCost: null })}
            presets={optionalAmounts(typicalOneTimeCost(values))}
            help={`Include migration, training and testing. The example uses ${pct(APPROACH_COST[values.approach].share)} of today's annual cost.`}
            example={`Rehosting at 15% of ${money(120000)} costs ${money(18000)} once.`} />
          <PlanNumber label="Running both side by side" disabled={readOnly} max={24} whole
            value={values.overlapMonths} onSet={overlapMonths => set({ overlapMonths })} presets={overlap}
            help="Months the current environment stays on while Azure usage rises."
            example="With 3 months of overlap, variable Azure usage rises from one-third to two-thirds to full use." />
          <PlanNumber label="Staff time saved" disabled={readOnly} max={100}
            value={values.opsSavingPct} onSet={opsSavingPct => set({ opsSavingPct })} presets={percentChoices([0, 10, 20, 30, 40])}
            help="Share of current operations staff costs the move frees up. Confirm this with the team."
            example={`20% of ${money(2500)} frees up ${money(500)} per month.`} />
        </fieldset>
        <fieldset>
          <legend><span className="roi-step">3</span> Benefits and finance</legend>
          <PlanNumber label="Other benefits" disabled={readOnly} max={100}
            value={values.benefitPct} onSet={benefitPct => set({ benefitPct })} presets={percentChoices([0, 5, 10, 20])}
            help="Value of benefits such as less downtime, as a share of current monthly costs. Exclude savings already counted."
            example={`5% of ${money(10000)} gives ${money(500)} before the confidence adjustment.`} />
          {values.benefitPct > 0 && <PlanNumber label="Count them at" disabled={readOnly} max={100}
            value={values.benefitConfidencePct} onSet={benefitConfidencePct => set({ benefitConfidencePct })}
            presets={percentChoices([0, 25, 50, 75, 100])}
            help="Share of the benefits you expect to realize once migration is complete."
            example={`50% confidence counts ${money(250)} of a projected ${money(500)} benefit.`} />}
          <PlanNumber label="Cost of capital" disabled={readOnly} max={50}
            value={values.discountPct} onSet={discountPct => set({ discountPct })} presets={percentChoices([0, 5, 8, 10, 12, 15])}
            help="Annual rate finance uses to value future cash flows in today’s money."
            example={`At 10%, ${money(110)} in one year is worth ${money(100)} today.`} />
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
