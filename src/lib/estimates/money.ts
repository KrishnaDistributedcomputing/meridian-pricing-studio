export type Amount =
  | { blank: true }
  | { ok: true; value: string; symbol: string | null }
  | { ok: false };

export function parseAmount(raw: string): Amount {
  let text = raw.trim();
  if (!text || text === "-" || text === "—" || text === "–" || /^n\/?a$/i.test(text)) return { blank: true };
  let negative = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1).trim();
  }
  let symbol: string | null = null;
  const code = text.match(/^(USD|CAD|EUR|GBP|AUD)\b/i);
  if (code) {
    symbol = code[1].toUpperCase();
    text = text.slice(code[0].length).trim();
  }
  const marked = text.match(/^(CA\$|C\$|A\$|US\$|€|£|\$)/);
  if (marked) {
    symbol = symbol ?? marked[1];
    text = text.slice(marked[0].length).trim();
  } else {
    const loose = text.match(/^[^\d\-+.(]+/);
    if (loose?.[0]?.trim()) {
      symbol = symbol ?? loose[0].trim();
      text = text.slice(loose[0].length).trim();
    }
  }
  if (text.startsWith("-") || text.startsWith("+")) {
    negative = text.startsWith("-") ? !negative : negative;
    text = text.slice(1).trim();
  }
  const numeric = normalizeNumeric(text.replace(/\s/g, ""));
  if (numeric == null) return { ok: false };
  return { ok: true, value: `${negative ? "-" : ""}${numeric}`, symbol };
}

export function currencyFromSymbol(symbol: string | null): string | null {
  if (!symbol) return null;
  const compact = symbol.replace(/\s/g, "").toUpperCase();
  if (compact === "CA$" || compact === "C$" || compact === "CAD") return "CAD";
  if (compact === "A$" || compact === "AUD") return "AUD";
  if (compact === "€" || compact === "EUR") return "EUR";
  if (compact === "£" || compact === "GBP") return "GBP";
  if (compact === "$" || compact === "US$" || compact === "USD") return "USD";
  return /^[A-Z]{3}$/.test(compact) ? compact : null;
}

function normalizeNumeric(text: string): string | null {
  if (!text) return null;
  const dot = text.lastIndexOf(".");
  const comma = text.lastIndexOf(",");
  let body = text;
  if (dot >= 0 && comma >= 0) {
    body = comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (comma >= 0) {
    const parts = text.split(",");
    const last = parts[parts.length - 1] ?? "";
    const thousands = parts.length > 1 && last.length === 3 && parts.every((part, index) => (index === 0 ? /^\d{1,3}$/ : /^\d{3}$/).test(part));
    body = thousands || last.length !== 2 ? text.replace(/,/g, "") : `${parts[0]}.${last}`;
  } else if ((text.match(/\./g) ?? []).length > 1) {
    body = text.replace(/\./g, "");
  }
  if (!/^\d+(\.\d+)?$/.test(body)) return null;
  return body;
}

export function decimalSubtract(later: string, earlier: string): string {
  const negA = later.startsWith("-");
  const negB = earlier.startsWith("-");
  const a = negA ? later.slice(1) : later;
  const b = negB ? earlier.slice(1) : earlier;
  const scale = Math.max(fraction(a), fraction(b));
  const ai = BigInt(whole(a, scale)) * (negA ? BigInt(-1) : BigInt(1));
  const bi = BigInt(whole(b, scale)) * (negB ? BigInt(-1) : BigInt(1));
  return formatScaled(ai - bi, scale);
}

export function decimalAdd(values: string[]): string {
  const scale = values.reduce((max, value) => Math.max(max, fraction(value.replace("-", ""))), 0);
  const total = values.reduce((sum, value) => {
    const neg = value.startsWith("-");
    const body = neg ? value.slice(1) : value;
    return sum + BigInt(whole(body, scale)) * (neg ? BigInt(-1) : BigInt(1));
  }, BigInt(0));
  return formatScaled(total, scale);
}

function fraction(value: string): number {
  return value.split(".")[1]?.length ?? 0;
}

function whole(value: string, scale: number): string {
  const [unit, frac = ""] = value.split(".");
  return `${unit || "0"}${frac.padEnd(scale, "0")}`;
}

function formatScaled(value: bigint, scale: number): string {
  const neg = value < BigInt(0);
  const digits = (neg ? -value : value).toString().padStart(scale + 1, "0");
  if (scale === 0) return `${neg ? "-" : ""}${digits}`;
  const unit = digits.slice(0, digits.length - scale);
  const frac = digits.slice(digits.length - scale);
  return `${neg ? "-" : ""}${unit}.${frac}`;
}

export function moneyText(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text;
}
