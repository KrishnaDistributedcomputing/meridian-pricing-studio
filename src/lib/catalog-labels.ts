/** Meter names often repeat their SKU ("Cloud" / "Cloud Data Movement"); drop the repeated words. */
export function meterLabel(sku: string, meter: string): string {
  const s = sku.trim();
  const m = meter.trim();
  if (!s || !m || m.toLowerCase() === s.toLowerCase()) return m;
  if (m.toLowerCase().startsWith(`${s.toLowerCase()} `)) {
    const rest = m.slice(s.length).trim();
    return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : m;
  }
  return m;
}

export type RateRow<T> = { kind: "heading"; sku: string } | { kind: "rate"; rate: T; title: string; detail: string };

/**
 * Lays out a product's rates: a SKU with several meters gets one heading and its meters under it,
 * named without the repeated SKU; a SKU with one meter stays a single row.
 */
export function layoutRates<T extends { skuName: string; meterName: string }>(rates: readonly T[]): RateRow<T>[] {
  const counts = new Map<string, number>();
  for (const rate of rates) counts.set(rate.skuName, (counts.get(rate.skuName) ?? 0) + 1);
  const rows: RateRow<T>[] = [];
  let last: string | null = null;
  for (const rate of rates) {
    const trimmed = meterLabel(rate.skuName, rate.meterName);
    if ((counts.get(rate.skuName) ?? 0) > 1 && rate.skuName) {
      if (rate.skuName !== last) rows.push({ kind: "heading", sku: rate.skuName });
      rows.push({ kind: "rate", rate, title: trimmed, detail: "" });
    } else {
      const title = rate.skuName || rate.meterName;
      rows.push({ kind: "rate", rate, title, detail: rate.skuName && trimmed !== rate.skuName ? trimmed : "" });
    }
    last = rate.skuName;
  }
  return rows;
}
