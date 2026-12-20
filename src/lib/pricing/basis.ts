import { componentModel, componentOnly, modelRate, pickBook, wantsHybridBenefit } from "./engine";
import type { BomLine, EstimateDocument, PriceBook, PricingModel, RiBilling } from "./types";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 12 });
const n = (value: number) => number.format(value);

/** Explain the exact billable units selected by costLine, before agreement discounts. */
export function billingBasis(line: BomLine, doc: Pick<EstimateDocument, "currency" | "hybridBenefit" | "devTest">): string {
  const currency = doc.currency === "USD" ? "$" : doc.currency + " ";
  function formula(book: PriceBook, model: PricingModel, billing: RiBilling, quantity: number, hours: number) {
    const rate = modelRate(book, model);
    const units = n(quantity);
    if (model === "payg" && book.tiers?.length) {
      const usage = book.usage ?? 0;
      const tiers = [...book.tiers].sort((a, b) => a.minimum - b.minimum);
      const spans = tiers.flatMap(({ minimum, price }, i) => {
        const count = Math.min(usage, tiers[i + 1]?.minimum ?? usage) - minimum;
        return count > 0 ? [n(count) + " × " + currency + n(price)] : [];
      });
      const subtotal = spans.join(" + ") || "0 units";
      return quantity === 1 ? subtotal : units + " × (" + subtotal + ")";
    }
    if (rate == null) return "Rate unavailable";
    const price = currency + n(rate);
    if (model === "ri-1m" || model === "ri-1" || model === "ri-3") {
      const months = model === "ri-1m" ? 1 : model === "ri-1" ? 12 : 36;
      return units + " × " + price + (billing === "upfront" ? " upfront" : " ÷ " + months + (months === 1 ? " month" : " months"));
    }
    if (book.unit === "hour") return units + " × " + n(hours) + " h × " + price + "/h";
    if (book.unit === "day") return units + " × (" + n(hours) + " h ÷ 24) × " + price + "/day";
    const usage = book.usage ?? (book.unit === "month" ? 1 : 0);
    return (quantity === 1 ? n(usage) : usage === 1 ? units : units + " × " + n(usage)) +
      " × " + price + (book.unit === "month" ? "/mo" : " per meter unit");
  }

  const parts: string[] = [];
  if (!componentOnly(line)) {
    const book = pickBook(line.prices, wantsHybridBenefit(doc.hybridBenefit, line.hybridBenefit), doc.devTest, line.model);
    parts.push(formula(book, line.model, line.riBilling, line.quantity, line.hoursPerMonth));
  }
  for (const component of line.components) {
    const { model, riBilling } = componentModel(line, component);
    const quantity = component.quantity * (component.perUnit ? line.quantity : 1);
    const text = formula(component.prices.standard, model, riBilling, quantity, component.hoursPerMonth);
    parts.push(component.label.replace(/^[\d,]+ × /, "") + " · " + text);
  }
  return parts.join("  +  ");
}
