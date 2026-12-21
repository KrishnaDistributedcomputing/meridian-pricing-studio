"use client";

import { useMemo } from "react";
import { useDisplayFormat } from "@/lib/display-client";
import type { BillingPart } from "@/lib/pricing/basis";

export function QuoteTime({ value }: { value: string }) {
  const { dateTime } = useDisplayFormat();
  return <time dateTime={value}>{dateTime(value)}</time>;
}

export function QuoteFormula({ parts, currency, fallback = "" }: {
  parts?: BillingPart[];
  currency: string;
  fallback?: string;
}) {
  const { settings, rate, money } = useDisplayFormat();
  const quantity = useMemo(() => new Intl.NumberFormat(settings.locale, { maximumFractionDigits: 12 }), [settings.locale]);
  if (!parts) return fallback.split("  +  ").join("\n+ ");
  return parts.map(part => {
    if (typeof part === "string") return part === "  +  " ? "\n+ " : part;
    if (typeof part === "number") return quantity.format(part);
    if (part.rate === 0) return "no charge";
    // Keep the source unit rate visible even if the account rounds totals to whole dollars.
    const decimals = quantity.formatToParts(part.rate).find(item => item.type === "fraction")?.value.length ?? 0;
    return decimals || Math.abs(part.rate) < 1 ? rate(part.rate, currency, decimals) : money(part.rate, currency);
  }).join("");
}
