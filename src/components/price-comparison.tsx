"use client";

import type { ReactNode } from "react";
import { useDisplayFormat } from "@/lib/display-client";

/** Common table cells for Azure imports, AI quotes and what-if sheets. */
export function usePriceComparison(currency: string) {
  const { money, rate } = useDisplayFormat();
  function row(key: string | number, label: ReactNode, a: number | string | null, b: number | string | null, preciseDelta?: string) {
    const delta = a == null || b == null ? null : preciseDelta == null ? Number(b) - Number(a) : Number(preciseDelta);
    const pct = delta == null || !Number(a) ? null : delta / Math.abs(Number(a)) * 100;
    const tone = !delta ? "" : delta > 0 ? "warn" : "good";
    const sign = delta !== null && delta > 0 ? "+" : "";
    // Show extra precision when the saved display settings would conceal a small change.
    const digits = delta && money(a, currency) === money(b, currency)
      ? Math.min(12, Math.max(2, 1 - Math.floor(Math.log10(Math.abs(delta))))) : undefined;
    const percent = pct == null ? "—" : Math.abs(pct) > 0 && Math.abs(pct) < 0.01
      ? (pct < 0 ? "Down <0.01%" : "Up <0.01%") : sign + pct.toFixed(2) + "%";
    return (
      <tr key={key}>
        <th scope="row">{label}</th>
        <td data-label="Before">{money(a, currency, digits)}</td>
        <td data-label="After">{money(b, currency, digits)}</td>
        <td data-label="Change" className={tone}>{delta == null ? "—" : sign + rate(delta, currency, 2)}</td>
        <td data-label="%" className={tone}>{percent}</td>
      </tr>
    );
  }
  const heading = (title: string) => <thead><tr><th scope="col">{title}</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th><th scope="col">%</th></tr></thead>;
  return { heading, row };
}
