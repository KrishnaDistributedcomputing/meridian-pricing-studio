"use client";

import { useState } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import type { UpfrontTerm } from "@/lib/pricing/types";
import { growthProjection } from "@/lib/growth";
import { CostHelpToggle } from "./cost-field";
import { growthPresets, PlanNumber } from "./plan-number";

/** What a monthly cost becomes over 1, 3 and 5 years at a yearly growth rate. */
export function GrowthProjection({ monthly, upfront = 0, terms, fixedMonthly = 0, currency, growthPct, onGrowthChange, readOnly = false }: {
  monthly: number;
  fixedMonthly?: number;
  upfront?: number;
  terms?: readonly UpfrontTerm[];
  currency: string;
  growthPct?: number;
  onGrowthChange?: (pct: number) => void;
  readOnly?: boolean;
}) {
  const { money: formatMoney } = useDisplayFormat();
  const [local, setLocal] = useState(growthPct ?? 10);
  const pct = onGrowthChange && growthPct != null ? growthPct : local;
  const rows = growthProjection(monthly, pct, upfront, terms, fixedMonthly);
  const money = (value: number) => formatMoney(value, currency);
  return (
    <section className="card pad growth-projection" data-cost-section aria-labelledby="growth-title">
      <div className="growth-head">
        <div>
          <h3 id="growth-title">Cost over 1, 3 and 5 years</h3>
          <p className="muted small">Today&apos;s monthly cost growing by a yearly rate, compounded monthly, at today&apos;s prices.
            {fixedMonthly > 0 && ` Commitments and support stay at ${money(fixedMonthly)} per month.`}
            {upfront > 0 && (terms?.length
              ? " Prepaid reservations renew at the same price when each term ends."
              : " The imported upfront cost is counted once because its renewal term is unknown.")}</p>
        </div>
        <CostHelpToggle />
      </div>
      <PlanNumber label="Growth a year" disabled={readOnly} min={-50} max={300} whole value={pct}
        onSet={onGrowthChange ?? setLocal} presets={growthPresets}
        help="Expected annual change in variable costs. Choose a negative rate for falling demand."
        example={`At 10% growth, ${money(1000)} in month 1 becomes ${money(1100)} in month 13 before fixed costs.`} />
      <div className="growth-grid">
        {rows.map((row) => (
          <div key={row.year} className="growth-card">
            <span className="growth-year">{row.year === 1 ? "1 year" : `${row.year} years`}</span>
            <b>{money(row.cumulative)}</b>
            <span className="muted small">total spend</span>
            <dl>
              <div><dt>Year {row.year} alone</dt><dd>{money(row.yearSpend)}</dd></div>
              <div><dt>Monthly by then</dt><dd>{money(row.monthlyAtEnd)}</dd></div>
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
