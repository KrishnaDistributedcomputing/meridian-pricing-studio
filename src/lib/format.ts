import { CURRENCIES, type CurrencyCode } from "./pricing/types";

export function currencyDigits(currency: string): number {
  return currency === "JPY" ? 0 : 2;
}

export function formatMoney(amount: number, currency: string, digits?: number): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const fraction = digits ?? currencyDigits(currency);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: CURRENCIES.includes(currency as CurrencyCode) ? currency : "USD",
      minimumFractionDigits: fraction,
      maximumFractionDigits: fraction,
    }).format(value);
  } catch {
    return `${value.toFixed(fraction)} ${currency}`;
  }
}

export function formatPercent(ratio: number | null, digits = 1): string {
  if (ratio == null || !Number.isFinite(ratio)) return "—";
  const value = ratio * 100;
  const sign = value > 0 ? "" : "";
  return `${sign}${value.toFixed(digits)}%`;
}

export function formatHourly(amount: number | null, currency: string): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  return formatMoney(amount, currency, amount >= 1 ? 3 : 4);
}

export function csvCell(value: string | number): string {
  const raw = String(value);
  const guarded = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(guarded)) return `"${guarded.replace(/"/g, '""')}"`;
  return guarded;
}

export function toCsv(rows: (string | number)[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
