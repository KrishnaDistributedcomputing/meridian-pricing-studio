import {
  HOURS_PER_MONTH,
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
  type UpfrontTerm,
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
  return value != null && Number.isFinite(value) && value >= 0;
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
  if (model !== "payg" || (book.tiers != null && !Array.isArray(book.tiers))) return false;
  if (book.tiers?.length) {
    const seen = new Set<number>();
    for (const tier of book.tiers) {
      if (!finite(tier?.minimum) || !finite(tier.price) || seen.has(tier.minimum)) return false;
      seen.add(tier.minimum);
    }
    // A free allowance must have an explicit zero-price opening tier.
    return seen.has(0);
  }
  return finite(book.payg);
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
  return rate * usage * qty;
}

/** The modeled hourly commitment covers each hour in an average month.
 * Runtime still determines PAYG, Spot, and any software outside a commitment. */
export function billedHours(model: PricingModel, runtime: number) {
  return model === "sp-1" || model === "sp-3" ? HOURS_PER_MONTH : runtime;
}

type RawCost = {
  fixedMonthly?: number;
  listUpfront: number;
  listMonthly: number;
  amortizedMonthly: number;
  paygMonthly: number;
  unpriced: boolean;
};

/** The rate for one billing unit, or the full term for a reservation. */
export function modelRate(book: PriceBook, model: PricingModel): number | undefined {
  const key = { "ri-1m": "rim", "ri-1": "ri1", "ri-3": "ri3", "sp-1": "sp1", "sp-3": "sp3",
    spot: "spot", low: "low", payg: "payg" } as const;
  return book[key[model]];
}

export function costBook(
  book: PriceBook,
  model: PricingModel,
  hours: number,
  quantity: number,
  riBilling: RiBilling,
): RawCost {
  const qty = quantity;
  const unavailable = { listUpfront: 0, listMonthly: 0, amortizedMonthly: 0, paygMonthly: 0, unpriced: true };
  if (!book || !finite(qty) || !finite(hours) || !["hour", "day", "month", "usage"].includes(book.unit) ||
      ((book.unit === "usage" || book.tiers?.length || book.usage !== undefined) && !finite(book.usage))) return unavailable;
  const paygMonthly = !bookHas(book, "payg") ? 0 : book.tiers?.length
    ? tieredCost(book.usage ?? 0, book.tiers) * qty
    : monthlyFromUnit(book, book.payg!, hours, qty);
  if (!bookHas(book, model)) return { ...unavailable, paygMonthly };
  if (model === "payg") {
    return { listUpfront: 0, listMonthly: paygMonthly, amortizedMonthly: paygMonthly, paygMonthly, unpriced: false };
  }
  const committed = model.startsWith("ri-") || model.startsWith("sp-");
  if (committed && book.commitmentLicenseHourly !== undefined && !finite(book.commitmentLicenseHourly)) {
    return { ...unavailable, paygMonthly };
  }
  const software = committed ? (book.commitmentLicenseHourly ?? 0) * hours * qty : 0;
  const rate = modelRate(book, model)!;

  if (model === "ri-1m" || model === "ri-1" || model === "ri-3") {
    const termMonths = reservationMonths(model);
    const amortized = (rate * qty) / termMonths + software;
    if (riBilling === "upfront") {
      return {
        listUpfront: rate * qty,
        listMonthly: software,
        amortizedMonthly: amortized,
        paygMonthly,
        unpriced: false,
      };
    }
    return { listUpfront: 0, listMonthly: amortized, fixedMonthly: rate * qty / termMonths, amortizedMonthly: amortized, paygMonthly, unpriced: false };
  }

  const listMonthly = monthlyFromUnit(book, rate, book.unit === "hour" ? billedHours(model, hours) : hours, qty) + software;
  return {
    ...(committed ? { fixedMonthly: listMonthly - software } : {}),
    listUpfront: 0,
    listMonthly,
    amortizedMonthly: listMonthly,
    paygMonthly,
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

function reservationMonths(model: PricingModel): UpfrontTerm["months"] {
  return model === "ri-1m" ? 1 : model === "ri-1" ? 12 : 36;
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
  const months = reservationMonths(model);
  return {
    ...(riBilling === "upfront" && upfront > 0 ? { upfrontTerms: [{ amount: upfront, months }] } : {}),
    ...(raw.fixedMonthly ? { fixedMonthly: raw.fixedMonthly * factor } : {}),
    upfront,
    monthly,
    annual,
    tco3y: monthly * 36 + upfront * (36 / months),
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
    ...(target.upfrontTerms || extra.upfrontTerms
      ? { upfrontTerms: [...(target.upfrontTerms ?? []), ...(extra.upfrontTerms ?? [])] } : {}),
    ...(target.missingPayg || extra.missingPayg ? { missingPayg: true } : {}),
    ...(target.fixedMonthly || extra.fixedMonthly
      ? { fixedMonthly: (target.fixedMonthly ?? 0) + (extra.fixedMonthly ?? 0) } : {}),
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
  const cost = applyDiscount(raw, factor, model, riBilling);
  if (!bookHas(book, "payg")) cost.missingPayg = true;
  return cost;
}

export function componentModel(line: BomLine, component: BomComponent): { model: PricingModel; riBilling: RiBilling } {
  if (!component.followParent) return { model: component.model, riBilling: component.riBilling };
  return { model: line.model, riBilling: line.riBilling };
}

/** Site Recovery quotes a changed-data volume per VM. Apply the transfer
 * meter's tiers once to the combined volume, while billing each VM's fee. */
export function componentUsage(line: BomLine, component: BomComponent) {
  const quantity = component.quantity * (component.perUnit ? line.quantity : 1);
  const { prices } = component;
  const book = prices.standard;
  if (component.perUnit && !component.followParent && component.model === "payg" &&
      component.serviceName === "Bandwidth" && book?.tiers?.length && finite(book.usage) && finite(quantity)) {
    return { quantity: 1, prices: { ...prices, standard: { ...book, usage: book.usage * quantity } } };
  }
  return { quantity, prices };
}

// These resolvers put the entire bill in components. A VM always needs its own
// compute rate, even if the disks and network charges were quoted successfully.
export function componentOnly(line: BomLine): boolean {
  return line.components.length > 0 && ["aks", "bandwidth", "cassandra", "disk"].includes(line.kind);
}

/** Customer-entered Fabric licence and outside-service budgets are already net. */
export function isFabricAssumption(line: BomLine) {
  return line.kind === "snapshot" && (line.draft?.fabricAssumption === "pro" || line.draft?.fabricAssumption === "extra");
}

export function costLine(line: BomLine, doc: Pick<EstimateDocument, "eaDiscountPct" | "devTest" | "hybridBenefit"> & Partial<Pick<EstimateDocument, "currency">>): LineCost {
  if (doc.currency && line.pricedCurrency && line.pricedCurrency !== doc.currency) return { ...zeroLine(), unpriced: true };
  const factor = isFabricAssumption(line) ? 1 : discountFactor(doc.eaDiscountPct);
  const hybrid = wantsHybridBenefit(doc.hybridBenefit, line.hybridBenefit);
  let total = componentOnly(line)
    ? zeroLine()
    : costOne(line.prices, line.model, line.riBilling, line.hoursPerMonth, line.quantity, hybrid, doc.devTest, factor);
  const missingCompute = line.kind === "vm" && total.unpriced;
  for (const component of line.components) {
    const choice = componentModel(line, component);
    const { prices, quantity } = componentUsage(line, component);
    const part = costOne(
      prices,
      choice.model,
      choice.riBilling,
      component.hoursPerMonth,
      quantity,
      component.followParent && hybrid,
      component.followParent && doc.devTest,
      factor,
    );
    total = addCost(total, part);
  }
  // The quote and architecture export omit incomplete lines. Keep their
  // subtotals out of every rollup, including the PAYG comparison.
  if (total.unpriced || line.priceSource === "unpriced" || !finite(total.tco3y) || !finite(total.paygMonthly)) {
    return { ...zeroLine(), unpriced: true, ...(missingCompute ? { missingCompute } : {}) };
  }
  total.savingsPct = savings(total.paygMonthly, total.amortizedMonthly, !!total.missingPayg);
  return total;
}

export function costSheet(doc: EstimateDocument): SheetCost {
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
  let amortizedMonthly = 0;
  let unpricedCount = 0;
  doc.items.forEach((line, index) => {
    const cost = lines[index];
    if (cost.unpriced) {
      unpricedCount += 1;
      return;
    }
    listMonthly += cost.listMonthly;
    listUpfront += cost.listUpfront;
    listAnnual += cost.listAnnual;
    monthly += cost.monthly;
    upfront += cost.upfront;
    annual += cost.annual;
    tco3y += cost.tco3y;
    paygMonthly += cost.paygMonthly;
    amortizedMonthly += cost.amortizedMonthly;
    const family = line.serviceFamily || "Other";
    const bucket = families.get(family) ?? {
      family,
      monthly: 0,
      amortizedMonthly: 0,
      annual: 0,
      upfront: 0,
    };
    bucket.monthly += cost.monthly;
    bucket.amortizedMonthly += cost.amortizedMonthly;
    bucket.annual += cost.annual;
    bucket.upfront += cost.upfront;
    families.set(bucket.family, bucket);
  });
  const supportUsd = SUPPORT_MONTHLY_USD[doc.supportPlan] ?? 0;
  const units = doc.currency === "USD" ? 1 : doc.unitsPerUsd;
  const supportUnavailable = supportUsd > 0 && doc.currency !== "USD" &&
    (doc.fxSource === "unavailable" || !finite(units) || units === 0 || (units === 1 && doc.fxSource !== "live"));
  const supportMonthly = supportUnavailable || !supportUsd ? 0 : supportUsd * units;
  if (supportUnavailable) unpricedCount++;
  const netMonthly = monthly + supportMonthly;
  const netAnnual = annual + supportMonthly * 12;
  const netTco = tco3y + supportMonthly * 36;
  const savingsVsPaygPct = savings(paygMonthly, amortizedMonthly, unpricedCount > 0 || lines.some(line => line.missingPayg));
  return {
    upfront,
    monthly: netMonthly,
    annual: netAnnual,
    tco3y: netTco,
    listMonthly,
    listUpfront,
    listAnnual,
    eaSavingsMonthly: listMonthly - monthly,
    eaSavingsUpfront: listUpfront - upfront,
    supportMonthly,
    ...(supportUnavailable ? { supportUnavailable } : {}),
    paygMonthly,
    savingsVsPaygPct,
    unpricedCount,
    lines,
    byFamily: [...families.values()].sort((a, b) => b.amortizedMonthly - a.amortizedMonthly),
  };
}

export function lineSupportsModel(line: BomLine, model: PricingModel, sheetHybridBenefit = false): boolean {
  const hybrid = wantsHybridBenefit(sheetHybridBenefit, line.hybridBenefit);
  const followers = line.components.filter((component) => component.followParent);
  if (!followers.every((component) => bookHas(pickBook(component.prices, hybrid, false, model), model))) return false;
  if (componentOnly(line)) return followers.length > 0;
  return bookHas(pickBook(line.prices, hybrid, false, model), model);
}

/** Copy of the sheet with a commitment applied where that rate exists. Usage meters stay put. */
export function sheetWithModel(doc: EstimateDocument, model: PricingModel, riBilling: RiBilling = "monthly"): EstimateDocument {
  return {
    ...doc,
    items: doc.items.map((line) => {
      if (!lineSupportsModel(line, model, doc.hybridBenefit)) return line;
      return {
        ...line,
        model,
        riBilling: model.startsWith("ri-") ? riBilling : line.riBilling,
        components: line.components.map((component) =>
          component.followParent
            ? { ...component, model, riBilling: model.startsWith("ri-") ? riBilling : component.riBilling }
            : component,
        ),
      };
    }),
  };
}

