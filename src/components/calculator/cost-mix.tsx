"use client";

import { useDisplayFormat } from "../../lib/display-client";
import { useId, useState } from "react";
import { currencyDigits, formatPercent } from "@/lib/format";
import s from "./cost-mix.module.css";

type Item = { id: string; name: string; value: number };

// Each path owns only its own arc, so even a small slice remains clickable.
function arc(start: number, share: number) {
  function point(turn: number) {
    const angle = turn * Math.PI * 2;
    return `${100 + 82 * Math.sin(angle)} ${100 - 82 * Math.cos(angle)}`;
  }
  const gap = share === 1 ? 0 : Math.min(.003, share * .08);
  const length = share - gap;
  const from = start + gap / 2;
  return `M${point(from)} A82 82 0 ${length > .5 ? 1 : 0} 1 ${point(from + length)}`;
}

function percentage(share: number) {
  if (share > 0 && share < .001) return "<0.1%";
  if (share < 1 && share > .999) return ">99.9%";
  return formatPercent(share, Number.isInteger(share * 100) ? 0 : 1);
}

export function CostMix({ items, currency }: { items: Item[]; currency: string }) {
  const { money: formatMoney, settings } = useDisplayFormat();
  const displayDigits = settings.precision === "auto" ? currencyDigits(currency) : Number(settings.precision);
  const [selected, setSelected] = useState<string | null>(null);
  const title = useId();
  const total = items.reduce((sum, item) => sum + item.value, 0);
  let sum = 0;
  const slices = items.map((item, index) => {
    const start = total ? sum / total : 0;
    const share = total ? item.value / total : 0;
    sum += item.value;
    return { ...item, start, share, color: `var(--mix-${index % 8})`, percent: percentage(share) };
  });
  const current = slices.find((item) => item.id === selected);
  const value = current?.value ?? total;
  const money = (n: number) => n > 0 && n < 10 ** -displayDigits
    ? `<${formatMoney(10 ** -displayDigits, currency)}` : formatMoney(n, currency);
  const amount = money(value);
  const short = amount.length > 11
    ? new Intl.NumberFormat(settings.locale, { notation: "compact", maximumFractionDigits: 2 }).format(value)
    : amount;
  function toggle(id: string) {
    setSelected((prev) => prev === id ? null : id);
  }

  return (
    <section className={s.card} aria-labelledby={title}>
      <div className={s.heading}>
        <h3 id={title}>Cost mix</h3>
        <span>Monthly · {currency}</span>
      </div>
      <div className={s.body}>
        <div className={s.chart} aria-hidden="true">
          <svg viewBox="0 0 200 200" fill="none">
            <circle cx="100" cy="100" r="82" stroke="var(--line)" strokeWidth="22" />
            {slices.map((item) => item.share > 0 && (
              <g key={item.id} stroke={item.color} strokeWidth={current?.id === item.id ? 30 : 24}
                opacity={current && current.id !== item.id ? .33 : 1} onClick={() => toggle(item.id)}>
                <title>{item.name} · {money(item.value)} · {item.percent}</title>
                {item.share === 1 ? <circle cx="100" cy="100" r="82" /> : <path d={arc(item.start, item.share)} />}
              </g>
            ))}
          </svg>
          <div className={s.center}>
            <span>{current && total > 0 ? current.percent : current ? "Selected" : "Total"}</span>
            <strong data-long={short.length > 8}>{short}</strong>
            <span>{currency} / mo</span>
          </div>
        </div>
        <div className={s.legend} role="group" aria-label="Monthly cost by service">
          {slices.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === current?.id}
              onClick={() => toggle(item.id)} title={item.name}>
              <i style={{ backgroundColor: item.color }} />
              <span className={s.name}>{item.name}</span>
              <span className={s.share}>{total ? item.percent : "—"}</span>
              <span className={s.amount}>{money(item.value)}</span>
            </button>
          ))}
          {!slices.length && <span>No services selected.</span>}
        </div>
      </div>
      <div className={s.summary} role="status">
        <span title={current?.name}>
          {current ? `${current.name} · ${amount}${total ? " · " + current.percent : ""}`
            : total ? `${amount} total · Select a service to see its share.` : "No monthly charges for this option."}
        </span>
        {current && <button type="button" onClick={() => setSelected(null)}>Show total</button>}
      </div>
    </section>
  );
}
