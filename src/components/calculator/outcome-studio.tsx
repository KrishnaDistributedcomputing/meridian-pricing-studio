"use client";

import { useDisplayFormat } from "../../lib/display-client";
import { useState } from "react";
import { projectOutcomes, type OutcomeProjection, type Runway } from "../../lib/calculator/outcomes";
import { CostField, CostHelpToggle } from "../cost-field";
import s from "./outcome-studio.module.css";

export type OutcomeInputs = Omit<Runway, "monthly"> & { unit: string };

export const defaultOutcome: OutcomeInputs = {
  unit: "completed order", target: 10000, successPct: 90, value: 2.5,
  fixedPct: 85, startPct: 20, rampMonths: 6, upfront: 0,
};

type Props = {
  monthly: number | null;
  currency: string;
  source: string;
  value?: OutcomeInputs;
  onChange?: (next: OutcomeInputs) => void;
};

const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const assumptions = {
  target: {
    presets: [100, 500, 1000, 2000, 5000, 10000, 50000, 100000, 1000000],
    help: "All attempts in a fully adopted month, including failures.",
    example: "500 attempts a day for 20 days gives 10,000.",
  },
  successPct: {
    presets: [0, 25, 50, 65, 75, 80, 85, 90, 95, 99, 100],
    help: "Share of attempts that succeed.",
    example: "90% of 10,000 attempts gives 9,000 successes.",
  },
  value: {
    presets: [0, 0.01, 0.1, 0.35, 0.5, 1, 2.5, 5, 10, 15, 25, 50, 100],
    help: "Contribution from one success before cloud costs.",
    example: "100 orders at 2.50 each contribute 250.",
  },
  upfront: {
    presets: [0, 250, 500, 1000, 5000, 10000, 25000, 50000],
    help: "Setup paid once, outside the monthly price.",
    example: "A 5,000 setup fee adds 5,000 to month 1.",
  },
  startPct: {
    presets: [0, 5, 10, 20, 25, 50, 75, 100],
    help: "Month 1 demand for a phased rollout.",
    example: "20% of a 10,000 target starts at 2,000 attempts.",
  },
  rampMonths: {
    presets: Array.from({ length: 12 }, (_, i) => i + 1),
    help: "When adoption reaches 100%.",
    example: "Month 6 scales up through June if you start in January.",
  },
  fixedPct: {
    presets: [0, 10, 25, 50, 75, 85, 90, 100],
    help: "Share of monthly costs you pay even without traffic.",
    example: "85% of 1,000 keeps 850 fixed and 150 variable.",
  },
};
const examples = [
  { name: "Commerce", unit: "completed order", target: 10000, successPct: 90, value: 2.5 },
  { name: "Support", unit: "case resolved", target: 2000, successPct: 75, value: 15 },
  { name: "AI app", unit: "answer accepted", target: 50000, successPct: 65, value: 0.35 },
];

type Money = (n: number) => string;

function CostChart({ plan, inputs, currency, money }: {
  plan: OutcomeProjection; inputs: OutcomeInputs; currency: string; money: Money;
}) {
  const [cumulative, setCumulative] = useState(true);
  const [index, setIndex] = useState(0);
  const staged = plan.months.map((m) => cumulative ? m.stagedCumulative : m.staged);
  const full = plan.months.map((m) => cumulative ? m.fullCumulative : m.full);
  const high = Math.max(...full);
  const month = plan.months[index];
  const x = (i: number) => 100 * (i + .5) / 12;
  const y = (n: number) => high > 0 ? 100 * (1 - n / high) : 100;
  const points = (values: number[]) => values.map((value, i) => `${x(i)},${y(value)}`);
  const pct = (n: number) => count.format(100 * n / inputs.target) + "%";
  const emphasized = cumulative ? "Through month " : "Month ";
  return (
    <div className={s.figure}>
      <span className={s.audience}>Architecture &amp; operations</span>
      <div className={s.row}>
        <h3>Cost and adoption · {currency}</h3>
        <div className={s.toggle} role="group" aria-label="Cost chart view">
          <button type="button" aria-pressed={cumulative} onClick={() => setCumulative(true)}>Cumulative</button>
          <button type="button" aria-pressed={!cumulative} onClick={() => setCumulative(false)}>Monthly</button>
        </div>
      </div>
      <div className={s.legend}><span>Phased</span><span>Full from day one</span><span>Demand</span></div>
      <div className={s.chart}>
        <div className={s.plot}>
          {(high ? [0, .25, .5, .75, 1] : [0]).map((ratio) => (
            <div className={s.gridline} key={ratio} style={{ bottom: ratio * 100 + "%" }}><span>{compact.format(high * ratio)}</span></div>
          ))}
          <svg role="img" viewBox="0 0 100 100" preserveAspectRatio="none"
            aria-label={`${cumulative ? "Cumulative" : "Monthly"} costs over 12 months. ${emphasized}${index + 1}, phased ${money(staged[index])}, full ${money(full[index])}.`}>
            <polygon points={[...points(staged), ...points(full).reverse()].join(" ")} fill="currentColor" opacity=".1" />
            <polyline points={points(staged).join(" ")} stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" fill="none" />
            <polyline points={points(full).join(" ")} stroke="var(--muted, #53657a)" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" fill="none" />
          </svg>
          <div className={s.cursor} style={{ left: x(index) + "%" }}>
            <i style={{ top: y(full[index]) + "%" }} /><i style={{ top: y(staged[index]) + "%" }} />
          </div>
        </div>
        <div className={s.bars} role="group" aria-label="Select a month to inspect demand and cost">
          {plan.months.map((m, i) => (
            <button key={m.month} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}
              aria-label={`Month ${m.month}, demand ${pct(m.demand)}, phased ${money(staged[i])}, full ${money(full[i])}`}>
              <span><i style={{ height: m.demand / inputs.target * 100 + "%" }} /></span>{m.month}
            </button>
          ))}
        </div>
      </div>
      <div className={s.readout} aria-live="polite">
        <span>{emphasized}{month.month}<b>{money(staged[index])} phased</b></span>
        <span>Full from day one<b>{money(full[index])}</b></span>
        <span>Month {month.month} demand<b>{pct(month.demand)} · {count.format(month.demand)} attempts</b></span>
      </div>
      <p>Select a bar to inspect a month. <b>Example</b> For month 3, Monthly shows that month alone. Cumulative adds months 1 through 3. Both plans serve the same demand.</p>
    </div>
  );
}

function payback(plan: OutcomeProjection, key: "stagedCumulative" | "fullCumulative", value: number) {
  if (plan.months[11][key] === 0) return "No spend";
  let successes = 0;
  for (const month of plan.months) {
    successes += month.outcomes;
    if (month[key] > 0 && successes * value >= month[key]) return "Month " + month.month;
  }
  return "Not in year 1";
}

function Scorecard({ plan, inputs, money, currency }: {
  plan: OutcomeProjection; inputs: OutcomeInputs; money: Money; currency: string;
}) {
  const options = [
    { name: "Phased", spend: plan.staged, unit: plan.stagedUnit, net: plan.stagedNet, key: "stagedCumulative" },
    { name: "Full from day one", spend: plan.full, unit: plan.fullUnit, net: plan.fullNet, key: "fullCumulative" },
  ] as const;
  return (
    <div className={s.score}>
      <span className={s.audience}>Business &amp; finance</span>
      <h3>Year one · {currency}</h3>
      <div className={s.stats}>
        <span>Spend avoided<b>{money(plan.saved)}</b></span>
        <span>Expected successes<b>{count.format(plan.outcomes)}</b></span>
        <span>Gross contribution<b>{money(plan.benefit)}</b></span>
      </div>
      <div className={s.options}>
        {options.map((option) => (
          <article key={option.key}>
            <h4>{option.name}</h4>
            <span>Cost per {inputs.unit.trim() || "success"}</span>
            <strong>{option.unit === null ? "No successes" : money(option.unit)}</strong>
            <div className={s.spend} aria-hidden="true"><i style={{ width: (plan.full ? option.spend / plan.full : 0) * 100 + "%" }} /></div>
            <p>{money(option.spend)} total spend</p>
            <p>Net contribution <b data-loss={option.net < 0}>{money(option.net)}</b></p>
            <p>Break-even <b>{payback(plan, option.key, inputs.value)}</b></p>
          </article>
        ))}
      </div>
      <p>Bars compare total spend. Net contribution deducts it from the value of successful outcomes. Break-even is the first month cumulative value covers cumulative spend.</p>
    </div>
  );
}

export function OutcomeStudio({ monthly, currency, source, value, onChange }: Props) {
  const { money: formatMoney, settings } = useDisplayFormat();
  const [local, setLocal] = useState(value ?? defaultOutcome);
  const inputs = value && onChange ? value : local;
  const money = (n: number) => formatMoney(n, currency, settings.precision === "auto" && n !== 0 && Math.abs(n) < 1 ? 4 : undefined);
  const plan = monthly === null ? null : projectOutcomes({ ...inputs, monthly });
  function update(patch: Partial<OutcomeInputs>) {
    const next = { ...inputs, ...patch };
    if (!value || !onChange) setLocal(next);
    onChange?.(next);
  }
  function field(key: keyof Omit<OutcomeInputs, "unit">, label: string, min = 0, max?: number) {
    const n = inputs[key];
    const whole = key === "target" || key === "rampMonths";
    const invalid = !Number.isFinite(n) || n < min || (max !== undefined && n > max) || (whole && !Number.isSafeInteger(n));
    return (
      <CostField compact label={label} {...assumptions[key]} onPick={raw => update({ [key]: Number(raw) })}>
        <input className="text-input" type="number" required min={min} max={max} step={whole ? 1 : "any"} aria-invalid={invalid}
          value={Number.isFinite(n) ? n : ""} onChange={(e) => update({ [key]: e.currentTarget.valueAsNumber })} />
      </CostField>
    );
  }
  return (
    <section className={s.studio} aria-label="Outcome-based costing">
      <div className={s.intro}>
        <div><h2>Cost per successful outcome</h2>
          <p>Compare scaling with adoption against paying for full capacity from day one.</p></div>
        <div className={s.baseline}><span>Full-scale PAYG · {currency} / month</span>
          <strong>{monthly !== null && Number.isFinite(monthly) && monthly >= 0 ? money(monthly) : "Awaiting pricing"}</strong>
          <span>{source}</span>
        </div>
      </div>
      <div className={s.layout}>
        <div className={s.inputs} data-cost-section>
          <span className={s.audience}>Product owner</span>
          <div className={s.row}><h3>Assumptions</h3><button type="button" onClick={() => update(defaultOutcome)}>Reset examples</button></div>
          <p>Choose an example or enter your own volumes and contribution before cloud costs.</p>
          <div className={s.examples}>{examples.map(({ name, ...fields }) =>
            <button key={name} type="button" onClick={() => update(fields)}>{name}</button>)}</div>
          <CostHelpToggle />
          <div className={s.fields}>
            <CostField className={s.wide} compact label="One successful outcome" presets={examples.map(item => item.unit)}
              help="Name the result you count. This changes the label only." example="For checkout, count a completed order after payment."
              onPick={unit => update({ unit })}>
              <input className="text-input" maxLength={60} placeholder="e.g. completed order" value={inputs.unit} onChange={(e) => update({ unit: e.target.value })} />
            </CostField>
            {field("target", "Attempts / month at scale", 1)}
            {field("successPct", "Success rate (%)", 0, 100)}
            {field("value", `Value per success (${currency})`)}
            {field("upfront", `One-time setup (${currency})`)}
            {field("startPct", "Starting demand (%)", 0, 100)}
            {field("rampMonths", "Full demand month (1–12)", 1, 12)}
            {field("fixedPct", "Fixed baseline (%)", 0, 100)}
            <div className={s.floor}>Fixed cost / month<b>{plan && monthly !== null ? money(monthly * inputs.fixedPct / 100) : "—"}</b></div>
          </div>
          {plan && monthly !== null && <div className={s.split}>
            <div className={s.spend} aria-hidden="true"><i style={{ width: inputs.fixedPct + "%" }} /></div>
            <div className={s.row}><span>{count.format(inputs.fixedPct)}% fixed</span><span>{count.format(100 - inputs.fixedPct)}% variable</span></div>
          </div>}
          <p>Verify the minimum monthly charges for the firewall, VPN gateway and other required services. The fixed share is an example.</p>
          <p>Demand grows linearly to the target month. Choose month 1 to start at full demand. Only the variable share scales with use.</p>
        </div>
        <div className={s.results}>
          {plan ? <>
            <CostChart plan={plan} inputs={inputs} currency={currency} money={money} />
            <Scorecard plan={plan} inputs={inputs} money={money} currency={currency} />
          </> : monthly === null ? (
            <div className={s.empty} role="status">
              <h3>Add a full-scale price</h3>
              <p>Import a PAYG estimate or price every service in your design. To explore the comparison first, open the demo with sample pricing.</p>
              <p>Your assumptions can be edited while you wait. The forecast appears once every line has a price.</p>
            </div>
          ) : <div className={s.empty} role="alert"><h3>Check the inputs</h3>
            <p>Use percentages from 0 to 100, a whole month from 1 to 12 and a positive whole number of attempts. Enter nonnegative amounts within a reasonable range.</p></div>}
        </div>
      </div>
      <div className={s.guide}>
        <h3>Plan the rollout</h3>
        <ol>
          <li><b>Protect the foundation</b>Keep mandatory security, connectivity, resilience and minimum application capacity in the fixed baseline.</li>
          <li><b>Scale in steps</b>Start with pilot demand. Add workers and throughput as usage grows. Test latency and failure recovery before each increase.</li>
          <li><b>Check the economics</b>Compare observed cost per success each month. Consider reservations or savings plans only for measured, sustained demand.</li>
        </ol>
        <p>Both scenarios charge setup once in month 1. Full provisioning pays the full monthly run rate each month. Reservation prepayments belong in a separate cash-flow comparison. Exclude charges already amortized in your estimate.</p>
        <div className={s.links}>
          <a href="https://learn.microsoft.com/en-us/azure/well-architected/cost-optimization/cost-model" target="_blank" rel="noreferrer">Azure Well-Architected cost modeling</a>
          <a href="https://learn.microsoft.com/en-us/cloud-computing/finops/framework/quantify/unit-economics" target="_blank" rel="noreferrer">Microsoft FinOps unit economics</a>
        </div>
      </div>
    </section>
  );
}
