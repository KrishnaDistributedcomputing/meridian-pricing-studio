import type { createDisplayFormat } from "@/lib/display-format";
import type { BillingPart } from "@/lib/pricing/basis";

type Money = ReturnType<typeof createDisplayFormat>["money"];

/** Display only. A missing rate, a known zero and a small charge are distinct. */
export function chargeLabel(
  amount: number | null | undefined, currency: string, money: Money, zeroLabel = "No charge modeled",
) {
  if (amount == null || !Number.isFinite(amount)) return "Needs price";
  if (amount === 0) return zeroLabel;
  const magnitude = Math.abs(amount);
  if (magnitude < 0.01) {
    const [mantissa, exponent] = magnitude.toExponential().split("e");
    const digits = (mantissa.split(".")[1]?.length ?? 0) - Number(exponent);
    if (digits <= 8) return money(amount, currency, digits);
    return amount > 0 ? "< " + money(.01, currency, 2) : "> " + money(-.01, currency, 2);
  }
  // A whole-unit display preference can otherwise hide a genuine charge or credit.
  return magnitude < 1 && money(magnitude, currency) === money(0, currency)
    ? money(amount, currency, 2) : money(amount, currency);
}

/** Only infer a reason when the meter formula itself supports it. */
export function zeroMeterLabel(parts?: BillingPart[]) {
  if (!parts?.length) return undefined;
  if (parts.length === 1 && parts[0] === "0 units") return "No usage";
  const quantities = parts.filter(part => typeof part === "number");
  if (quantities.length && quantities.every(n => n === 0)) return "No usage";
  const rates = parts.filter(part => typeof part === "object");
  if (rates.length && rates.every(part => part.rate === 0)) return "No charge at this usage";
  return undefined;
}
