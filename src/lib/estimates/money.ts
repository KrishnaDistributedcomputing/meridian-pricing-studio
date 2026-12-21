export type Amount =
  | { blank: true }
  | { ok: true; value: string; symbol: string | null }
  | { ok: false };

export function parseAmount(raw: string): Amount {
  let text = raw.trim();
  if (!text || text === "-" || text === "—" || text === "–" || /^n\/?a$/i.test(text)) return { blank: true };
  let negative = false;
  let signed = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    signed = true;
    text = text.slice(1, -1).trim();
  } else if (/^[+-]/.test(text)) {
    signed = true;
    negative = text.startsWith("-");
    text = text.slice(1).trim();
  }
  let symbol: string | null = null;
  const code = text.match(/^([A-Z]{3})\b/i);
  if (code) {
    symbol = code[1].toUpperCase();
    text = text.slice(code[0].length).trim();
  }
  const marked = text.match(/^(CA\$|C\$|A\$|US\$|€|£|₹|\$)/i);
  if (marked) {
    if (symbol && marked[1] !== "$" && currencyFromSymbol(marked[1]) !== symbol) return { ok: false };
    symbol = symbol ?? marked[1];
    text = text.slice(marked[0].length).trim();
  }
  if (text.startsWith("-") || text.startsWith("+")) {
    if (signed) return { ok: false };
    negative = text.startsWith("-");
    text = text.slice(1).trim();
  }
  const numeric = normalizeNumeric(text);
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
  if (compact === "₹" || compact === "INR") return "INR";
  if (compact === "$" || compact === "US$" || compact === "USD") return "USD";
  return /^[A-Z]{3}$/.test(compact) ? compact : null;
}

function normalizeNumeric(text: string): string | null {
  if (/^\d+(\.\d+)?$/.test(text)) return text;
  // Excel and JSON may serialize small charges using scientific notation.
  const sci = /^(\d+)(?:\.(\d+))?[eE]([+-]?\d{1,2})$/.exec(text);
  if (sci) {
    const digits = sci[1] + (sci[2] ?? "");
    const point = sci[1].length + Number(sci[3]);
    if (point <= 0) return "0." + "0".repeat(-point) + digits;
    if (point >= digits.length) return digits.padEnd(point, "0");
    return digits.slice(0, point) + "." + digits.slice(point);
  }
  if (/^[.,]\d+$/.test(text)) return "0." + text.slice(1);
  if (/^\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?$/.test(text)) return text.replace(/\s/g, "").replace(",", ".");
  // A single comma before three digits is ambiguous. Preserve conventional
  // 1,234 grouping, while treating 0,125 and longer fractions as decimals.
  if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(text)) return text.replace(/,/g, "");
  if (/^\d+,\d+$/.test(text)) return text.replace(",", ".");
  if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(text)) return text.replace(/\./g, "").replace(",", ".");
  return null;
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

