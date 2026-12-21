import { toCsv } from "./format";

export type CurrencyRow = [string, number | string | null | undefined];
export type RetailRatio = { from:string; to:string; rate:number; fetchedAt:string };

export function convertAmount(value: CurrencyRow[1], rate: number) {
  if (value == null || (typeof value === "string" && !/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value.trim()))) return null;
  const result = Number(String(value).replaceAll(",", "")) * rate;
  return rate > 0 && Number.isFinite(result) ? result : null;
}

export function currencyCsv(rows: CurrencyRow[], fx: RetailRatio) {
  return toCsv([
    ["Meridian planning comparison", "East US D2s v5 Linux PAYG retail ratio", fx.fetchedAt],
    ["Rate", "1 " + fx.from, fx.rate + " " + fx.to],
    ["Cost", fx.from + " original", fx.to + " approximate"],
    ...rows.map(([label, amount]) => {
      const value = convertAmount(amount,fx.rate);
      return [label.trim(), value == null ? "" : amount!, value ?? ""];
    }),
  ]);
}
