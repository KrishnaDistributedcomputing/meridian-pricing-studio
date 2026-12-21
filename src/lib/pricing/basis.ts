import { billedHours, componentModel, componentOnly, isFabricAssumption, modelRate, pickBook, wantsHybridBenefit } from "./engine";
import type { BomLine, EstimateDocument, PriceBook, PricingModel, RiBilling } from "./types";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 12 });
type Terms = Pick<EstimateDocument, "currency" | "hybridBenefit" | "devTest">;

// Only selected quantities, unit rates and labels are needed by the viewer.
// Keep the rest of the sheet, including alternate prices, on the server.
export type BillingPart = string | number | { rate: number };

/** Explain the exact billable units selected by costLine, before agreement discounts. */
export function billingBasisParts(line: BomLine, doc: Terms): BillingPart[] {
  function formula(book: PriceBook, model: PricingModel, billing: RiBilling, quantity: number, hours: number): BillingPart[] {
    const rate = modelRate(book, model);
    if (model === "payg" && book.tiers?.length) {
      const usage = book.usage ?? 0;
      const tiers = [...book.tiers].sort((a, b) => a.minimum - b.minimum);
      const subtotal: BillingPart[] = [];
      tiers.forEach(({ minimum, price }, i) => {
        const count = Math.min(usage, tiers[i + 1]?.minimum ?? usage) - minimum;
        if (count > 0) {
          if (subtotal.length) subtotal.push(" + ");
          subtotal.push(count, " × ", { rate: price });
        }
      });
      if (!subtotal.length) subtotal.push("0 units");
      return quantity === 1 ? subtotal : [quantity, " × (", ...subtotal, ")"];
    }
    if (rate == null) return ["Rate unavailable"];
    const price = { rate };
    const software: BillingPart[] = (book.commitmentLicenseHourly ?? 0) > 0 && (model.startsWith("ri-") || model.startsWith("sp-"))
      ? [" + Windows Server licence · ", quantity, " × ", hours, " h × ", { rate: book.commitmentLicenseHourly! }, "/h"]
      : [];
    if (model === "ri-1m" || model === "ri-1" || model === "ri-3") {
      const months = model === "ri-1m" ? 1 : model === "ri-1" ? 12 : 36;
      return [quantity, " × ", price, billing === "upfront" ? " upfront" : " ÷ " + months + (months === 1 ? " month" : " months"), ...software];
    }
    if (book.unit === "hour") return [quantity, " × ", billedHours(model, hours), model.startsWith("sp-") ? " committed h × " : " h × ", price, "/h", ...software];
    if (book.unit === "day") return [quantity, " × (", hours, " h ÷ 24) × ", price, "/day"];
    const usage = book.usage ?? (book.unit === "month" ? 1 : 0);
    const units = quantity === 1 ? [usage] : usage === 1 ? [quantity] : [quantity, " × ", usage];
    return [...units, " × ", price, book.unit === "month" ? "/mo" : " per meter unit"];
  }

  const parts: BillingPart[] = [];
  const hybrid = wantsHybridBenefit(doc.hybridBenefit, line.hybridBenefit);
  if (!componentOnly(line)) {
    const book = pickBook(line.prices, hybrid, doc.devTest, line.model);
    parts.push(...formula(book, line.model, line.riBilling, line.quantity, line.hoursPerMonth));
    if (isFabricAssumption(line)) parts.push(" · Fixed budget, no agreement discount");
  }
  for (const component of line.components) {
    const { model, riBilling } = componentModel(line, component);
    const quantity = component.quantity * (component.perUnit ? line.quantity : 1);
    if (parts.length) parts.push("  +  ");
    const book = pickBook(component.prices, component.followParent && hybrid, component.followParent && doc.devTest, model);
    parts.push(component.label.replace(/^[\d,]+ × /, "") + " · ",
      ...formula(book, model, riBilling, quantity, component.hoursPerMonth));
  }
  return parts;
}

/** Stable plain text used in API responses and quote fingerprints. */
export function billingBasisText(parts: BillingPart[], code: string): string {
  const currency = code === "USD" ? "$" : code + " ";
  return parts.map(part => typeof part === "string" ? part : typeof part === "number"
    ? number.format(part) : currency + number.format(part.rate)).join("");
}

export function billingBasis(line: BomLine, doc: Terms): string {
  return billingBasisText(billingBasisParts(line, doc), doc.currency);
}
