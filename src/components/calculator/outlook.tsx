import { useDisplayFormat } from "../../lib/display-client";
import { useId, useState } from "react";
import { PLAN_SHORT } from "@/lib/commitment-plan";
import type { Scenario } from "@/lib/calculator/types";
import s from "./outlook.module.css";

export function Outlook({ current, baseline, currency, workbook }: { workbook: boolean; current: Scenario; baseline: Scenario; currency: string }) {
  const { money: formatMoney } = useDisplayFormat();
  const id = useId();
  const months = current.model.endsWith("-3") ? 36 : 12;
  const [month, setMonth] = useState(months);
  const selected = current.monthly!;
  const payg = current.model === "payg";
  const reference = payg ? baseline.list! : baseline.monthly!;
  const referenceLabel = payg ? (workbook ? "Exported PAYG" : "Retail PAYG") : "Net PAYG";
  const label = payg ? "Net PAYG" : PLAN_SHORT[current.model];
  const money = (n: number) => formatMoney(n, currency);
  const delta = (reference - selected) * month;
  const high = Math.max(reference, selected) * months;
  const tick = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  const x = (m: number) => 60 + 348 * m / months;
  const y = (value: number) => 151 - 128 * value / (high || 1);
  const distinct = Math.abs(reference - selected) > .000001;
  const ticks = high ? [0, .25, .5, .75, 1] : [0];
  return (
    <section className={s.outlook} aria-label="Cumulative cost projection">
      <div className={s.heading}>
        <h3>Cumulative cost</h3>
        <span>{months} months · {currency}</span>
      </div>
      <div className={s.legend}>
        <span>{label}</span>
        {distinct && <span>{referenceLabel}</span>}
      </div>
      <svg viewBox="0 0 430 178" role="img" aria-label={`Month ${month}. ${label} ${money(selected * month)}. ${referenceLabel} ${money(reference * month)}.`}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="var(--accent)" stopOpacity=".22" /><stop offset="1" stopColor="var(--accent)" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {ticks.map((ratio) => <g key={ratio}>
          <line x1="60" y1={y(high * ratio)} x2="408" y2={y(high * ratio)} stroke="var(--line)" />
          <text x="52" y={y(high * ratio) + 4} textAnchor="end">{tick.format(high * ratio)}</text>
        </g>)}
        {[0, .25, .5, .75, 1].map((ratio) => <text key={ratio} x={x(ratio * months)} y={172} textAnchor="middle">{ratio * months}m</text>)}
        <path fill={`url(#${id})`} d={`M 60 151 L 408 ${y(selected * months)} V151Z`} />
        {distinct && <line x1="60" y1="151" x2="408" y2={y(reference * months)} stroke="var(--muted)" strokeWidth="2" strokeDasharray="6 5" />}
        <line x1="60" y1="151" x2="408" y2={y(selected * months)} stroke="var(--accent)" strokeWidth="3" />
        <line x1={x(month)} x2={x(month)} y1="15" y2="151" stroke="var(--muted)" opacity=".55" strokeDasharray="2 3" />
        {distinct && <circle cx={x(month)} cy={y(reference * month)} r="4" fill="var(--muted)" />}
        <circle cx={x(month)} cy={y(selected * month)} r="5" fill="var(--accent)" stroke="var(--bg-elev)" strokeWidth="2" />
      </svg>
      <label className={s.period}>Projection month
        <select className="text-input" aria-describedby={id + "-help"} value={month}
          onChange={e => setMonth(Number(e.currentTarget.value))}>
          {Array.from({ length: months }, (_, index) => <option key={index} value={index + 1}>Month {index + 1}</option>)}
        </select>
      </label>
      <input aria-label="Projection month" aria-describedby={id + "-help"} type="range" min="1" max={months} value={month}
        onChange={(e) => setMonth(Number(e.target.value))} />
      <div className={s.result} aria-live="polite">
        <span>Month {month} <strong>{money(selected * month)}</strong></span>
        {distinct && <span>{money(Math.abs(delta))} {delta > 0 ? "below" : "above"} {referenceLabel}</span>}
      </div>
      <p id={id + "-help"}>Compare total spend through the selected month at constant usage. <b>Example</b> Month 6 includes six monthly charges. Upfront charges are spread over their terms.</p>
    </section>
  );
}
