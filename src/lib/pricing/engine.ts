import {
  HOURS_PER_MONTH,
  HOURS_PER_THREE_YEARS,
  HOURS_PER_YEAR,
  SUPPORT_MONTHLY_USD,
  type BomComponent,
  type BomLine,
  type EstimateDocument,
  type FamilyRollup,
  type LineCost,
  type PriceBook,
  type PriceSet,
  type PricingModel,
  type RiBilling,
  type SheetCost,
} from "./types";

export function clampEa(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.min(50, Math.max(0, percent));
}

export function tieredCost(units: number, tiers: { minimum: number; price: number }[]): number {
  if (!Number.isFinite(units) || units <= 0 || tiers.length === 0) return 0;
  const sorted = [...tiers].filter((tier) => Number.isFinite(tier.minimum) && Number.isFinite(tier.price));
  sorted.sort((a, b) => a.minimum - b.minimum);
  let cost = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const start = sorted[i].minimum;
    const end = i + 1 < sorted.length ? sorted[i + 1].minimum : Number.POSITIVE_INFINITY;
    if (units <= start) break;
    const span = Math.min(units, end) - start;
    if (span > 0) cost += span * sorted[i].price;
  }
  return cost;
}

export function discountFactor(eaPercent: number): number {
  return 1 - clampEa(eaPercent) / 100;
}

function finite(value: number | undefined): value is number {
  return value != null && Number.isFinite(value);
}

export function bookHas(book: PriceBook | undefined, model: PricingModel): boolean {
  if (!book) return false;
  if (model === "ri-1m") return finite(book.rim);
  if (model === "ri-1") return finite(book.ri1);
  if (model === "ri-3") return finite(book.ri3);
  if (model === "sp-1") return finite(book.sp1);
  if (model === "sp-3") return finite(book.sp3);
  if (model === "spot") return finite(book.spot);
  if (model === "low") return finite(book.low);
  return finite(book.payg) || Boolean(book.tiers && book.tiers.length);
}

function monthlyFromUnit(book: PriceBook, rate: number, hours: number, quantity: number): number {
  const qty = Number.isFinite(quantity) ? quantity : 0;
  const hrs = Number.isFinite(hours) ? hours : HOURS_PER_MONTH;
  if (book.unit === "hour") return rate * hrs * qty;
  if (book.unit === "day") return rate * (hrs / 24) * qty;
  if (book.unit === "month") {
    const usage = Number.isFinite(book.usage) ? (book.usage as number) : 1;
    return rate * usage * qty;
  }
  const usage = Number.isFinite(book.usage) ? (book.usage as number) : 0;
  if (book.tiers && book.tiers.length) return tieredCost(usage, book.tiers) * qty;
  return rate * usage * qty;
}

type RawCost = {
  listUpfront: number;
  listMonthly: number;
  amortizedMonthly: number;
  paygMonthly: number;
  unpriced: boolean;
};

export function costBook(
  book: PriceBook,
  model: PricingModel,
  hours: number,
  quantity: number,
  riBilling: RiBilling,
): RawCost {
  const qty = Number.isFinite(quantity) ? quantity : 0;
  const paygMonthly = finite(book.payg)
    ? monthlyFromUnit(book, book.payg, hours, qty)
    : book.tiers && book.tiers.length
      ? monthlyFromUnit(book, 0, hours, qty)
      : 0;
  const paygKnown = finite(book.payg) || Boolean(book.tiers && book.tiers.length);

  if (model === "ri-1m" || model === "ri-1" || model === "ri-3") {
    const commitment = model === "ri-1m" ? book.rim : model === "ri-1" ? book.ri1 : book.ri3;
    if (!finite(commitment)) {
      return { listUpfront: 0, listMonthly: 0, amortizedMonthly: 0, paygMonthly, unpriced: true };
    }
    const termMonths = model === "ri-1m" ? 1 : model === "ri-1" ? 12 : 36;
    const amortized = (commitment * qty) / termMonths;
    if (riBilling === "upfront") {
      return {
        listUpfront: commitment * qty,
        listMonthly: 0,
        amortizedMonthly: amortized,
        paygMonthly,
        unpriced: false,
      };
    }
    return { listUpfront: 0, listMonthly: amortized, amortizedMonthly: amortized, paygMonthly, unpriced: false };
  }

  if (model === "payg" && book.tiers && book.tiers.length) {
    const listMonthly = tieredCost(book.usage ?? 0, book.tiers) * qty;
    return {
      listUpfront: 0,
      listMonthly,
      amortizedMonthly: listMonthly,
      paygMonthly: listMonthly,
      unpriced: false,
    };
  }

  const rate =
    model === "spot" ? book.spot : model === "low" ? book.low : model === "sp-1" ? book.sp1 : model === "sp-3" ? book.sp3 : book.payg;
  if (!finite(rate)) {
    return { listUpfront: 0, listMonthly: 0, amortizedMonthly: 0, paygMonthly: paygKnown ? paygMonthly : 0, unpriced: true };
  }
  const listMonthly = monthlyFromUnit(book, rate, hours, qty);
  return {
    listUpfront: 0,
    listMonthly,
    amortizedMonthly: listMonthly,
    paygMonthly: paygKnown ? paygMonthly : listMonthly,
    unpriced: false,
  };
}

export function wantsHybridBenefit(sheetOn: boolean, lineFlag: boolean | null): boolean {
  if (lineFlag === false) return false;
  if (lineFlag === true) return true;
  return sheetOn;
}

export function pickBook(set: PriceSet, hybrid: boolean, devTest: boolean, model: PricingModel): PriceBook {
  if (hybrid && bookHas(set.ahb, model)) return set.ahb as PriceBook;
  const consumption = model === "payg" || model === "spot" || model === "low";
  if (devTest && consumption && bookHas(set.devtest, model)) return set.devtest as PriceBook;
  return set.standard;
}

function horizon(model: PricingModel, riBilling: RiBilling, monthly: number, upfront: number): number {
  if (model === "ri-1" && riBilling === "upfront") return upfront * 3;
  if (model === "ri-3" && riBilling === "upfront") return upfront;
  return upfront + monthly * 36;
}

function savings(paygMonthly: number, amortizedMonthly: number, unpriced: boolean): number | null {
  if (unpriced || paygMonthly <= 0) return null;
  return (paygMonthly - amortizedMonthly) / paygMonthly;
}

function applyDiscount(raw: RawCost, factor: number, model: PricingModel, riBilling: RiBilling): LineCost {
  const listMonthly = raw.listMonthly;
  const listUpfront = raw.listUpfront;
  const monthly = listMonthly * factor;
  const upfront = listUpfront * factor;
  const amortizedMonthly = raw.amortizedMonthly * factor;
  const annual = monthly * 12;
  const listAnnual = listMonthly * 12;
  return {
    upfront,
    monthly,
    annual,
    tco3y: horizon(model, riBilling, monthly, upfront),
    listUpfront,
    listMonthly,
    listAnnual,
    amortizedMonthly,
    paygMonthly: raw.paygMonthly * factor,
    savingsPct: savings(raw.paygMonthly, raw.amortizedMonthly, raw.unpriced),
    unpriced: raw.unpriced,
  };
}

function addCost(target: LineCost, extra: LineCost): LineCost {
  return {
    upfront: target.upfront + extra.upfront,
    monthly: target.monthly + extra.monthly,
    annual: target.annual + extra.annual,
    tco3y: target.tco3y + extra.tco3y,
    listUpfront: target.listUpfront + extra.listUpfront,
    listMonthly: target.listMonthly + extra.listMonthly,
    listAnnual: target.listAnnual + extra.listAnnual,
    amortizedMonthly: target.amortizedMonthly + extra.amortizedMonthly,
    paygMonthly: target.paygMonthly + extra.paygMonthly,
    savingsPct: null,
    unpriced: target.unpriced || extra.unpriced,
  };
}

function zeroLine(): LineCost {
  return {
    upfront: 0,
    monthly: 0,
    annual: 0,
    tco3y: 0,
    listUpfront: 0,
    listMonthly: 0,
    listAnnual: 0,
    amortizedMonthly: 0,
    paygMonthly: 0,
    savingsPct: null,
    unpriced: false,
  };
}

function costOne(
  prices: PriceSet,
  model: PricingModel,
  riBilling: RiBilling,
  hours: number,
  quantity: number,
  hybrid: boolean,
  devTest: boolean,
  factor: number,
): LineCost {
  const book = pickBook(prices, hybrid, devTest, model);
  const raw = costBook(book, model, hours, quantity, riBilling);
  return applyDiscount(raw, factor, model, riBilling);
}

function componentModel(line: BomLine, component: BomComponent): { model: PricingModel; riBilling: RiBilling } {
  if (!component.followParent) return { model: component.model, riBilling: component.riBilling };
  return { model: line.model, riBilling: line.riBilling };
}

export function costLine(line: BomLine, doc: Pick<EstimateDocument, "eaDiscountPct" | "devTest" | "hybridBenefit">): LineCost {
  const factor = discountFactor(doc.eaDiscountPct);
  const hybrid = wantsHybridBenefit(doc.hybridBenefit, line.hybridBenefit);
  const parentBook = pickBook(line.prices, hybrid, doc.devTest, line.model);
  const parentEmpty = !bookHas(parentBook, line.model) && line.components.length > 0;
  let total = parentEmpty
    ? zeroLine()
    : costOne(line.prices, line.model, line.riBilling, line.hoursPerMonth, line.quantity, hybrid, doc.devTest, factor);
  for (const component of line.components) {
    const choice = componentModel(line, component);
    const part = costOne(
      component.prices,
      choice.model,
      choice.riBilling,
      component.hoursPerMonth,
      component.perUnit ? component.quantity * (Number.isFinite(line.quantity) ? line.quantity : 0) : component.quantity,
      false,
      false,
      factor,
    );
    total = addCost(total, part);
  }
  const compare = total.amortizedMonthly > 0 ? total.amortizedMonthly : total.monthly;
  total.savingsPct = total.paygMonthly > 0 ? (total.paygMonthly - compare) / total.paygMonthly : null;
  return total;
}

export function costSheet(doc: EstimateDocument): SheetCost {
  const factor = discountFactor(doc.eaDiscountPct);
  const lines = doc.items.map((line) => costLine(line, doc));
  const families = new Map<string, FamilyRollup>();
  let listMonthly = 0;
  let listUpfront = 0;
  let listAnnual = 0;
  let monthly = 0;
  let upfront = 0;
  let annual = 0;
  let tco3y = 0;
  let paygMonthly = 0;
  let unpricedCount = 0;
  doc.items.forEach((line, index) => {
    const cost = lines[index];
    listMonthly += cost.listMonthly;
    listUpfront += cost.listUpfront;
    listAnnual += cost.listAnnual;
    monthly += cost.monthly;
    upfront += cost.upfront;
    annual += cost.annual;
    tco3y += cost.tco3y;
    paygMonthly += cost.paygMonthly;
    if (cost.unpriced) unpricedCount += 1;
    const bucket = families.get(line.serviceFamily) ?? {
      family: line.serviceFamily || "Other",
      monthly: 0,
      annual: 0,
      upfront: 0,
    };
    bucket.monthly += cost.monthly;
    bucket.annual += cost.annual;
    bucket.upfront += cost.upfront;
    families.set(bucket.family, bucket);
  });
  const supportUsd = SUPPORT_MONTHLY_USD[doc.supportPlan] ?? 0;
  const units = doc.currency === "USD" ? 1 : doc.unitsPerUsd > 0 ? doc.unitsPerUsd : 1;
  const supportMonthly = supportUsd * units;
  const netMonthly = monthly + supportMonthly;
  const netAnnual = annual + supportMonthly * 12;
  const netTco = tco3y + supportMonthly * 36;
  const savingsVsPaygPct = paygMonthly > 0 ? (paygMonthly - monthly) / paygMonthly : null;
  return {
    upfront,
    monthly: netMonthly,
    annual: netAnnual,
    tco3y: netTco,
    listMonthly,
    listUpfront,
    listAnnual,
    eaSavingsMonthly: listMonthly - listMonthly * factor,
    eaSavingsUpfront: listUpfront - listUpfront * factor,
    supportMonthly,
    paygMonthly,
    savingsVsPaygPct,
    unpricedCount,
    lines,
    byFamily: [...families.values()].sort((a, b) => b.monthly + b.upfront / 12 - (a.monthly + a.upfront / 12)),
  };
}

export function reservationHourly(commitment: number, model: "ri-1m" | "ri-1" | "ri-3"): number {
  return commitment / (model === "ri-1m" ? HOURS_PER_MONTH : model === "ri-1" ? HOURS_PER_YEAR : HOURS_PER_THREE_YEARS);
}

export function canUseModel(set: PriceSet, model: PricingModel, hybrid: boolean): boolean {
  const book = hybrid && set.ahb ? set.ahb : set.standard;
  if (bookHas(book, model)) return true;
  return lineOrComponentsHave(set, model);
}

function lineOrComponentsHave(set: PriceSet, model: PricingModel): boolean {
  return bookHas(set.standard, model) || bookHas(set.ahb, model);
}

export function lineSupportsModel(line: BomLine, model: PricingModel): boolean {
  if (bookHas(pickBook(line.prices, line.hybridBenefit === true, false, model), model)) return true;
  if (bookHas(line.prices.standard, model) || bookHas(line.prices.ahb, model)) return true;
  return line.components.some((component) => component.followParent && bookHas(component.prices.standard, model));
}

/** Copy of the sheet with a commitment applied where that rate exists. Usage meters stay put. */
export function sheetWithModel(doc: EstimateDocument, model: PricingModel, riBilling: RiBilling = "monthly"): EstimateDocument {
  return {
    ...doc,
    items: doc.items.map((line) => {
      const next = lineSupportsModel(line, model) ? model : line.model;
      return {
        ...line,
        model: next,
        riBilling: next.startsWith("ri-") ? riBilling : line.riBilling,
        components: line.components.map((component) =>
          component.followParent && bookHas(component.prices.standard, model)
            ? { ...component, model, riBilling: model.startsWith("ri-") ? riBilling : component.riBilling }
            : component,
        ),
      };
    }),
  };
}

export function hourlyEquivalent(book: PriceBook, model: PricingModel): number | null {
  if (model === "ri-1m" && finite(book.rim)) return reservationHourly(book.rim, "ri-1m");
  if (model === "ri-1" && finite(book.ri1)) return reservationHourly(book.ri1, "ri-1");
  if (model === "ri-3" && finite(book.ri3)) return reservationHourly(book.ri3, "ri-3");
  if (model === "sp-1" && finite(book.sp1)) return book.sp1;
  if (model === "sp-3" && finite(book.sp3)) return book.sp3;
  if (model === "spot" && finite(book.spot)) return book.spot;
  if (model === "low" && finite(book.low)) return book.low;
  if (finite(book.payg) && book.unit === "hour") return book.payg;
  return null;
}
