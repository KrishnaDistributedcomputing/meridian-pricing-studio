"use client";

import { upfrontTerms } from "@/lib/pricing/renewals";
import { GrowthProjection } from "./growth-projection";
import { RoiCalculator } from "./roi-calculator";
import { useId, useMemo, useState } from "react";
import { forecast, workloadGroups, type Forecast } from "@/lib/finops/forecast";
import { applyRecommendation, combinedSavings, commitmentCoverage, PHASES, phaseOf, recommendations, type Recommendation } from "@/lib/finops/optimize";
import { governanceBicep } from "@/lib/finops/governance-kit";
import { HORIZONS, planOf } from "@/lib/finops/plan";
import { LIFECYCLE, readiness, type CheckStatus } from "@/lib/finops/readiness";
import { DIMENSION_LABEL, showback, showbackCsv, type ShowbackDimension, type ShowbackRow } from "@/lib/finops/showback";
import { useDisplayFormat } from "@/lib/display-client";
import { formatPercent } from "@/lib/format";
import type { EstimateDocument, FinopsPlan, MigrationWave, SheetCost } from "@/lib/pricing/types";
import { Pager, SortTh, useTable, type Sorters } from "./data-table";
import { Segmented } from "./ui";
import tabs from "./estimate-views.module.css";
import { CostField, CostHelpToggle } from "./cost-field";
import { budgetAmounts, growthPresets, PlanNumber } from "./plan-number";
import styles from "./finance-guide.module.css";

export type FinopsView = "bom" | "checklist" | "optimize" | "forecast" | "showback" | "readiness" | "diagram";

type PanelProps = {
  doc: EstimateDocument;
  cost: SheetCost;
  readOnly: boolean;
  update: (next: EstimateDocument) => void;
};

/** Everything the tab labels and the summary card need, computed once per sheet change. */
type WorkloadGroup = ReturnType<typeof workloadGroups>[number];

const WAVE_SORTERS: Sorters<WorkloadGroup> = {
  group: (group) => group.group,
  monthly: (group) => group.monthly,
};

const SHOWBACK_SORTERS: Sorters<ShowbackRow> = {
  key: (row) => row.key,
  lines: (row) => row.lines,
  direct: (row) => row.direct,
  shared: (row) => row.shared,
  total: (row) => row.total,
  annual: (row) => row.total,
  share: (row) => row.share,
};

export function useFinops(doc: EstimateDocument, cost: SheetCost) {
  return useMemo(() => {
    const recs = recommendations(doc, cost.lines);
    return {
      recs,
      ...combinedSavings(doc, recs, cost.lines),
      forecast: forecast(doc, cost),
      readiness: readiness(doc, cost),
      coverage: commitmentCoverage(doc, cost.lines),
    };
  }, [doc, cost]);
}

export function FinopsTabs({ value, onChange, recs, score }: { value: FinopsView; onChange: (view: FinopsView) => void; recs: number; score: number }) {
  return (
    <div className={`finops-tabs ${tabs.views}`}>
      <Segmented
        label="Sheet view"
        value={value}
        onChange={onChange}
        options={[
          { value: "bom", label: "Bill of materials" },
          { value: "checklist", label: "SKU checklist" },
          { value: "diagram", label: "Generate diagram" },
          { value: "optimize", label: recs ? `Optimize (${recs})` : "Optimize" },
          { value: "forecast", label: "Budget & forecast" },
          { value: "showback", label: "Showback" },
          { value: "readiness", label: `Readiness ${score}%` },
        ]}
      />
    </div>
  );
}

export function FinopsSummary({ doc, finops, onOpen }: { doc: EstimateDocument; finops: ReturnType<typeof useFinops>; onOpen: (view: FinopsView) => void }) {
  const { money: formatMoney } = useDisplayFormat();
  const plan = planOf(doc);
  const fc = finops.forecast;
  return (
    <div className="card pad finops-summary">
      <div className="muted">FinOps</div>
      <button type="button" className="finops-line" onClick={() => onOpen("optimize")}>
        <span>Potential savings</span>
        <b className={`num ${finops.savings > 0 ? "good" : ""}`}>{finops.savings > 0 ? `${formatMoney(finops.savings, doc.currency)} / mo` : "None found"}</b>
      </button>
      <button type="button" className="finops-line" onClick={() => onOpen("forecast")}>
        <span>Budget</span>
        <b className={`num ${fc.firstOverrun ? "bad" : fc.firstAlert ? "warn-text" : ""}`}>
          {plan.monthlyBudget > 0 ? (fc.firstOverrun ? `Over in ${fc.firstOverrun.label}` : fc.firstAlert ? `Alert in ${fc.firstAlert.label}` : "On track") : "Not set"}
        </b>
      </button>
      <button type="button" className="finops-line" onClick={() => onOpen("optimize")}>
        <span>Commitment coverage</span>
        <b className="num">{finops.coverage.ratio == null ? "—" : formatPercent(finops.coverage.ratio, 0)}</b>
      </button>
      <button type="button" className="finops-line" onClick={() => onOpen("readiness")}>
        <span>Adoption readiness</span>
        <b className="num">{finops.readiness.score}%</b>
      </button>
    </div>
  );
}

/* ----------------------------- Optimize ----------------------------- */

const KIND_LABEL: Record<Recommendation["kind"], string> = {
  commitment: "Commitment",
  "hybrid-benefit": "Licensing",
  schedule: "Scheduling",
  "dev-test": "Dev/Test",
  spot: "Spot",
};

export function OptimizePanel({ doc, cost, readOnly, update, finops }: PanelProps & { finops: ReturnType<typeof useFinops> }) {
  const { money: formatMoney } = useDisplayFormat();
  const { recs, savings, coverage } = finops;
  const current = cost.tco3y / 36;
  const applyable = recs.filter((rec) => rec.patches.length);
  return (
    <div className="finops-panel">
      <div className="finops-kpis">
        <Kpi label="Monthly today" value={formatMoney(current, doc.currency)} note="Includes support and amortized reservations" />
        <Kpi label="Potential savings" value={`${formatMoney(savings, doc.currency)} / mo`} tone={savings > 0 ? "good" : undefined} note={current > 0 && savings > 0 ? `Up to ${formatPercent(savings / current, 0)} of the bill · ${formatMoney(savings * 12, doc.currency)} a year` : undefined}>
          {!readOnly && applyable.length > 1 ? <button type="button" className="text-btn" onClick={() => update(finops.optimized)}>Apply best combination</button> : null}
        </Kpi>
        <Kpi label="Commitment coverage" value={coverage.ratio == null ? "—" : formatPercent(coverage.ratio, 0)} note="Always-on compute on a reservation or savings plan. Target 60–80%." />
      </div>
      {recs.length === 0 ? (
        <p className="card pad muted">
          No savings found on today&apos;s prices. Steady compute is committed, non-production is scheduled and licences are applied where the sheet can tell. Set Environment on each line for sharper advice.
        </p>
      ) : (
        <>
          {PHASES.map((phase) => {
            const items = recs.filter((rec) => phaseOf(rec.kind) === phase.id);
            if (!items.length) return null;
            return (
              <section key={phase.id} className="rec-phase" aria-label={phase.title}>
                <header className="rec-phase-head">
                  <h3>{phase.title}</h3>
                  <span className="muted small">{phase.summary}</span>
                </header>
                <ol className="rec-list">
                  {items.map((rec) => (
                    <li key={rec.id} className="card pad rec">
                      <div className="rec-head">
                        <span className="pill">{KIND_LABEL[rec.kind]}</span>
                        <span className="pill quiet">{rec.effort === "low" ? "Low effort" : "Needs a decision"}</span>
                        <b className="num good rec-save">{formatMoney(rec.monthlySavings, doc.currency)} / mo</b>
                        {!readOnly && rec.patches.length ? (
                          <button type="button" className="text-btn rec-apply" onClick={() => update(applyRecommendation(doc, rec))} aria-label={`Apply: ${rec.title}`}>Apply</button>
                        ) : null}
                      </div>
                      <h4>{rec.title}</h4>
                      <p>{rec.detail}</p>
                      <p className="muted small">{rec.caveat}</p>
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
          <p className="muted small">Each recommendation compares one change with today&apos;s sheet. Potential savings use the lowest priced combination available on each line. Dev/Test subscription changes require a separate decision and are excluded.</p>
        </>
      )}
    </div>
  );
}

/* ------------------------- Budget & forecast ------------------------- */

export function ForecastPanel({ doc, cost, readOnly, update, finops }: PanelProps & { finops: ReturnType<typeof useFinops> }) {
  const { money: formatMoney } = useDisplayFormat();
  const waveHelp = useId();
  const plan = planOf(doc);
  const fc = finops.forecast;
  const renewals = useMemo(() => upfrontTerms(cost), [cost]);
  const groups = useMemo(() => workloadGroups(doc, cost), [doc, cost]);
  const waveTable = useTable(groups, WAVE_SORTERS);
  const setPlan = (patch: Partial<FinopsPlan>) => update({ ...doc, finops: { ...plan, ...patch } });
  const waveFor = (group: string): MigrationWave => plan.waves.find((wave) => wave.group === group) ?? { group, startOffset: 0, rampMonths: 1 };
  const setWave = (group: string, patch: Partial<MigrationWave>) => {
    const next = { ...waveFor(group), ...patch };
    const others = plan.waves.filter((wave) => wave.group !== group);
    setPlan({ waves: next.startOffset === 0 && next.rampMonths === 1 ? others : [...others, next] });
  };
  return (
    <div className="finops-panel">
      <div className="card pad" data-cost-section>
        <div className="growth-head"><h3>Budget</h3><CostHelpToggle /></div>
        <div className={styles.plan}>
          <PlanNumber label={`Monthly budget (${doc.currency})`} disabled={readOnly} value={plan.monthlyBudget}
            onSet={monthlyBudget => setPlan({ monthlyBudget })}
            presets={[{ value: 0, label: "No budget set" }, ...budgetAmounts]}
            help="Monthly spending limit used to flag forecast overruns. Use your approved amount."
            example={`A budget of ${formatMoney(5000, doc.currency)} flags a month with ${formatMoney(5200, doc.currency)} of charges.`} />
          <PlanNumber label="Alert at %" disabled={readOnly} value={plan.alertPct} min={1} max={200} whole
            onSet={alertPct => setPlan({ alertPct })} presets={[50, 70, 75, 80, 90, 95, 100].map(value => ({ value, label: value + "%" }))}
            help="Flag months reaching this share of the budget. This forecast sends no notifications."
            example={`80% of ${formatMoney(5000, doc.currency)} is ${formatMoney(4000, doc.currency)}.`} />
          <CostField label="First month" help="Calendar month when the forecast starts." example="Choose April to start an April–March fiscal year.">
            <input className="text-input" type="month" disabled={readOnly} value={plan.startMonth} onChange={(event) => event.target.value && setPlan({ startMonth: event.target.value })} />
          </CostField>
          <CostField label="Horizon" help="How far ahead to forecast, including the first month." example="36 months covers three complete years.">
            <select className="text-input" disabled={readOnly} value={plan.horizonMonths} onChange={(event) => setPlan({ horizonMonths: Number(event.target.value) })}>
              {HORIZONS.map((months) => <option key={months} value={months}>{months} months</option>)}
            </select>
          </CostField>
          <PlanNumber label="Growth % a year" disabled={readOnly} min={-50} max={300} value={plan.growthPctPerYear}
            onSet={growthPctPerYear => setPlan({ growthPctPerYear })} presets={growthPresets}
            help="Annual change in usage costs, compounded monthly. Fixed commitments stay level."
            example={`At 10% growth, variable spend rises from ${formatMoney(1000, doc.currency)} to ${formatMoney(1100, doc.currency)} in a year.`} />
          <CostField label="Business unit" help="Name the activity you want to price individually."
            example="Select order to calculate the cost per order."
            presets={[{ value: "", label: "No unit selected" }, "active user", "order", "transaction", "resolved case", "request"]}
            onPick={unitName => setPlan({ unitName })}>
            <input className="text-input" maxLength={40} disabled={readOnly} value={doc.finops?.unitName ?? plan.unitName}
              placeholder="e.g. active user" onChange={(event) => setPlan({ unitName: event.target.value })} />
          </CostField>
          <PlanNumber label="Units a month" disabled={readOnly} value={plan.unitsPerMonth}
            onSet={unitsPerMonth => setPlan({ unitsPerMonth })}
            presets={[{ value: 0, label: "Volume not set" }, 100, 500, 1000, 5000, 10000, 50000, 100000, 1000000]}
            help="Monthly count at full usage. Set a business unit above to see the unit cost."
            example={`${formatMoney(5000, doc.currency)} divided by 1,000 orders costs ${formatMoney(5, doc.currency)} per order.`} />
        </div>
      </div>

      <GrowthProjection terms={renewals} fixedMonthly={fc.fixedMonthly} monthly={fc.steadyState} upfront={cost.upfront} currency={doc.currency} growthPct={plan.growthPctPerYear} readOnly={readOnly} onGrowthChange={(pct) => setPlan({ growthPctPerYear: Math.min(Math.max(pct, -50), 300) })} />
      <RoiCalculator terms={renewals} fixedMonthly={fc.fixedMonthly} azureMonthly={fc.steadyState} azureUpfront={cost.upfront} currency={doc.currency} growthPct={plan.growthPctPerYear} choices={plan.roi} readOnly={readOnly} onChange={(roi) => setPlan({ roi })} />

      <div className="finops-kpis">
        <Kpi label="Full run rate" value={`${formatMoney(fc.steadyState, doc.currency)} / mo`} note="Every wave live, before growth" />
        <Kpi label={`${plan.horizonMonths}-month total`} value={formatMoney(fc.total, doc.currency)} />
        <Kpi label="Peak month" value={fc.peak ? formatMoney(fc.peak.total, doc.currency) : "—"} note={fc.peak?.label} />
        {plan.unitName && plan.unitsPerMonth > 0 ? (
          <Kpi label={`Cost per ${plan.unitName}`} value={formatMoney(fc.steadyState / plan.unitsPerMonth, doc.currency, fc.steadyState / plan.unitsPerMonth < 1 ? 4 : 2)} note="Full run rate ÷ units a month" />
        ) : null}
        <Kpi
          label="Budget status"
          value={plan.monthlyBudget <= 0 ? "Not set" : fc.firstOverrun ? `Over in ${fc.firstOverrun.label}` : fc.firstAlert ? `Alert in ${fc.firstAlert.label}` : "Within budget"}
          tone={plan.monthlyBudget <= 0 ? undefined : fc.firstOverrun ? "bad" : fc.firstAlert ? "warn" : "good"}
        />
      </div>

      <div className="card pad">
        <ForecastChart fc={fc} currency={doc.currency} />
        <div className="year-row">
          {fc.years.map((year) => (
            <div key={year.label}><span className="muted">{year.label}</span><b className="num">{formatMoney(year.total, doc.currency)}</b></div>
          ))}
          <span className="year-actions">
            <button type="button" className="text-btn" onClick={() => download(`${slug(doc.name)}-forecast.csv`, forecastCsv(doc, fc), "text/csv")}>Forecast CSV</button>
            <button type="button" className="text-btn" onClick={() => download("governance.bicep", governanceBicep(doc), "text/plain")} title="An Azure budget with these alerts, and Azure Policy that requires the costCenter, owner and environment tags">Azure budget &amp; tag policy (Bicep)</button>
          </span>
        </div>
      </div>

      <div className="card pad">
        <h3>Migration waves</h3>
        <p className="muted small" id={waveHelp}>Select when each group starts and how long it takes to reach full usage. <b>Example</b> An April start with a 2-month ramp uses half the variable capacity in April and all of it in May. Commitments start in full in April.</p>
        <table className="table wave-table">
          <thead><tr><SortTh table={waveTable} sortKey="group">Workload</SortTh><SortTh table={waveTable} sortKey="monthly" numeric>Run rate</SortTh><th>Starts</th><th>Ramp</th></tr></thead>
          <tbody>
            {waveTable.rows.map((group) => {
              const wave = waveFor(group.group);
              return (
                <tr key={group.group}>
                  <td>{group.group} <span className="muted">· {group.lines} {group.lines === 1 ? "line" : "lines"}</span></td>
                  <td className="num">{formatMoney(group.monthly, doc.currency)}</td>
                  <td>
                    <select className="text-input" aria-label={`${group.group} start month`} aria-describedby={waveHelp} disabled={readOnly} value={wave.startOffset} onChange={(event) => setWave(group.group, { startOffset: Number(event.target.value) })}>
                      {wave.startOffset >= plan.horizonMonths && <option value={wave.startOffset}>Month {wave.startOffset + 1} · beyond forecast</option>}
                      {Array.from({ length: Math.min(36, plan.horizonMonths) }, (_, index) => <option key={index} value={index}>{fc.months[index]?.label ?? `Month ${index + 1}`}</option>)}
                    </select>
                  </td>
                  <td>
                    <select className="text-input" aria-label={`${group.group} ramp`} aria-describedby={waveHelp} disabled={readOnly} value={wave.rampMonths} onChange={(event) => setWave(group.group, { rampMonths: Number(event.target.value) })}>
                      {Array.from({ length: 24 }, (_, i) => i + 1).map((months) => <option key={months} value={months}>{months === 1 ? "All at once" : `${months} months`}</option>)}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <Pager table={waveTable} label="workloads" />
      </div>
    </div>
  );
}

function ForecastChart({ fc, currency }: { fc: Forecast; currency: string }) {
  const { money: formatMoney } = useDisplayFormat();
  const width = 720;
  const height = 220;
  const pad = { top: 12, right: 8, bottom: 24, left: 8 };
  const max = Math.max(1, fc.budget, ...fc.months.map((month) => month.total)) * 1.08;
  const slot = (width - pad.left - pad.right) / Math.max(1, fc.months.length);
  const y = (value: number) => pad.top + (height - pad.top - pad.bottom) * (1 - value / max);
  const every = fc.months.length > 24 ? 6 : fc.months.length > 12 ? 3 : 1;
  return (
    <figure className="forecast-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Monthly forecast over ${fc.months.length} months. Peak ${fc.peak ? formatMoney(fc.peak.total, currency) : "none"}${fc.budget > 0 ? `, budget ${formatMoney(fc.budget, currency)}` : ""}.`}>
        {fc.months.map((month, index) => {
          const top = y(month.total);
          return (
            <g key={month.key}>
              <rect className={`bar ${month.status}`} x={pad.left + index * slot + slot * 0.15} y={top} width={slot * 0.7} height={Math.max(0, height - pad.bottom - top)} rx={2}>
                <title>{`${month.label}: ${formatMoney(month.total, currency)}${month.upfront ? ` (includes ${formatMoney(month.upfront, currency)} upfront)` : ""}`}</title>
              </rect>
              {index % every === 0 ? <text className="axis" x={pad.left + index * slot + slot / 2} y={height - 6} textAnchor="middle">{month.label}</text> : null}
            </g>
          );
        })}
        {fc.budget > 0 ? (
          <>
            <line className="budget-line" x1={pad.left} x2={width - pad.right} y1={y(fc.budget)} y2={y(fc.budget)} />
            <text className="axis budget-label" x={width - pad.right - 4} y={y(fc.budget) - 4} textAnchor="end">Budget {formatMoney(fc.budget, currency, 0)}</text>
          </>
        ) : null}
      </svg>
      <figcaption className="chart-legend">
        <span><i className="swatch ok" /> Within budget</span>
        {fc.budget > 0 ? <><span><i className="swatch alert" /> Alert threshold reached</span><span><i className="swatch over" /> Over budget</span></> : null}
      </figcaption>
    </figure>
  );
}

function forecastCsv(doc: EstimateDocument, fc: Forecast): string {
  const groups = [...new Set(fc.months.flatMap((month) => Object.keys(month.byGroup)))];
  const head = ["Month", "Total", "Upfront", "Cumulative", "Status", ...groups];
  const rows = fc.months.map((month) => [month.key, month.total.toFixed(2), month.upfront.toFixed(2), month.cumulative.toFixed(2), month.status, ...groups.map((group) => (month.byGroup[group] ?? 0).toFixed(2))]);
  return [[`${doc.name} forecast (${doc.currency})`], head, ...rows].map((cells) => cells.map(csvSafe).join(",")).join("\r\n");
}

/* ------------------------------ Showback ----------------------------- */

export function ShowbackPanel({ doc, cost }: PanelProps) {
  const { money: formatMoney } = useDisplayFormat();
  const spreadHelp = useId();
  const [dimension, setDimension] = useState<ShowbackDimension>("costCenter");
  const [spread, setSpread] = useState(true);
  const data = useMemo(() => showback(doc, dimension, spread, cost), [doc, dimension, spread, cost]);
  const showbackTable = useTable(data.rows, SHOWBACK_SORTERS, { resetKey: dimension });
  return (
    <div className="finops-panel">
      <div className="card pad">
        <div className="showback-tools">
          <Segmented label="Allocate by" value={dimension} onChange={setDimension} options={(Object.keys(DIMENSION_LABEL) as ShowbackDimension[]).map((value) => ({ value, label: DIMENSION_LABEL[value] }))} />
          <label className="check"><input type="checkbox" aria-describedby={spreadHelp} checked={spread} onChange={(event) => setSpread(event.target.checked)} /> Spread shared platform and support</label>
          <button type="button" className="btn quiet" onClick={() => download(`${slug(doc.name)}-showback.csv`, showbackCsv(doc, data, dimension), "text/csv")}>Showback CSV</button>
        </div>
        <p className="muted small" id={spreadHelp}>Choose a grouping such as cost centre, then decide whether to distribute shared costs by direct spend. <b>Example</b> A cost centre with 30% of direct spend receives 30% of shared costs when enabled.</p>
        {data.allocatedRatio != null && data.allocatedRatio < 1 && dimension !== "group" ? (
          <p className="warn">{formatPercent(1 - data.allocatedRatio, 0)} of spend has no {DIMENSION_LABEL[dimension].toLowerCase()}. Set it on each line under Edit.</p>
        ) : null}
        <table className="table showback-table">
          <thead>
            <tr>
              <SortTh table={showbackTable} sortKey="key">{DIMENSION_LABEL[dimension]}</SortTh>
              <SortTh table={showbackTable} sortKey="lines" numeric>Lines</SortTh>
              <SortTh table={showbackTable} sortKey="direct" numeric>Direct</SortTh>
              {spread ? <SortTh table={showbackTable} sortKey="shared" numeric>Shared</SortTh> : null}
              <SortTh table={showbackTable} sortKey="total" numeric>Monthly</SortTh>
              <SortTh table={showbackTable} sortKey="annual" numeric>Annual</SortTh>
              <SortTh table={showbackTable} sortKey="share" numeric>Share</SortTh>
            </tr>
          </thead>
          <tbody>
            {showbackTable.rows.map((row) => (
              <tr key={row.key}>
                <td>{row.key}</td>
                <td className="num">{row.lines}</td>
                <td className="num">{formatMoney(row.direct, doc.currency)}</td>
                {spread ? <td className="num">{formatMoney(row.shared, doc.currency)}</td> : null}
                <td className="num"><b>{formatMoney(row.total, doc.currency)}</b></td>
                <td className="num">{formatMoney(row.total * 12, doc.currency)}</td>
                <td><span className="share-bar"><i style={{ width: `${Math.round(row.share * 100)}%` }} /></span> <span className="num muted">{formatPercent(row.share, 0)}</span></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td>Total</td><td /><td />{spread ? <td /> : null}<td className="num"><b>{formatMoney(data.total, doc.currency)}</b></td><td className="num">{formatMoney(data.total * 12, doc.currency)}</td><td /></tr>
          </tfoot>
        </table>
        <Pager table={showbackTable} label="rows" csv={{ filename: "showback", columns: { key: "Group", lines: "Lines", direct: "Direct monthly", shared: "Shared monthly", total: "Total monthly", share: "Share" } }} />
        <p className="muted small">Monthly figures spread upfront reservations over their term, the way Azure Cost Management shows amortized cost.</p>
      </div>
    </div>
  );
}

/* ------------------------------ Readiness ---------------------------- */

const STATUS_LABEL: Record<CheckStatus, string> = { pass: "Ready", warn: "Needs attention", fail: "Missing" };

export function ReadinessPanel({ finops }: { finops: ReturnType<typeof useFinops> }) {
  const { checks, score, passed, maturity } = finops.readiness;
  return (
    <div className="finops-panel">
      <div className="card pad readiness-head">
        <div className={`score-ring ${score >= 80 ? "good" : score >= 50 ? "warn" : "bad"}`} style={{ ["--score" as string]: `${score}` }}>
          <b className="num">{score}%</b>
        </div>
        <div>
          <h3>Adoption readiness <span className={`pill ${maturity === "Run" ? "good" : maturity === "Walk" ? "" : "warn"}`}>FinOps maturity: {maturity}</span></h3>
          <p className="muted">{passed} of {checks.length} checks pass. They follow Microsoft&apos;s FinOps guidance and the Well-Architected cost optimization checklist, grouped by the FinOps lifecycle: Inform, Optimize, Operate.</p>
        </div>
      </div>
      {LIFECYCLE.map((phase) => {
        const items = checks.filter((check) => check.phase === phase.id);
        if (!items.length) return null;
        return (
          <section key={phase.id} className="card pad">
            <h3>{phase.id} <span className="muted small">· {phase.summary}</span></h3>
            <ul className="check-list">
              {items.map((check) => (
                <li key={check.id} className={`check-item ${check.status}`}>
                  <span className={`status-dot ${check.status}`} aria-hidden="true" />
                  <div>
                    <div className="check-title"><b>{check.title}</b> <span className={`pill ${check.status === "pass" ? "" : "warn"}`}>{STATUS_LABEL[check.status]}</span></div>
                    <p>{check.finding}</p>
                    {check.status !== "pass" ? <p className="muted small">{check.action}</p> : null}
                    {check.refs.length ? <p className="refs">{check.refs.map((ref) => <span key={ref} className="ref">{ref}</span>)}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/* ------------------------------- shared ------------------------------ */

function Kpi({ label, value, note, tone, children }: { label: string; value: string; note?: string; tone?: "good" | "warn" | "bad"; children?: React.ReactNode }) {
  return (
    <div className="card pad kpi">
      <span className="muted">{label}</span>
      <b className={`num ${tone === "good" ? "good" : tone === "warn" ? "warn-text" : tone === "bad" ? "bad" : ""}`}>{value}</b>
      {note ? <span className="muted small">{note}</span> : null}
      {children}
    </div>
  );
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function slug(name: string): string {
  return name.replace(/[^\w.-]+/g, "-").slice(0, 60) || "pricing-sheet";
}

function csvSafe(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
