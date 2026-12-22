import { queryPrices, type RetailItem } from "@/lib/azure/client";
import { REGIONS } from "@/lib/azure/regions";
import { escapeOData } from "@/lib/azure/url";
import { retailTiers, validPlans } from "@/lib/azure/retail-rates";
import { splitVmBooks, vmRetailRows } from "@/lib/azure/resolve";
import { costBook, billedHours, modelRate } from "@/lib/pricing/engine";
import type { PriceBook, PricingModel } from "@/lib/pricing/types";
import { InputError } from "./contract";
import { market, decimal, engineLine, rate, source, type Args, type Breakdown, type Line } from "./pricing-core";

const models: Record<string, PricingModel> = {
  payg: "payg", spot: "spot", reservation_1y: "ri-1", reservation_3y: "ri-3", savings_1y: "sp-1", savings_3y: "sp-3",
};
function term(year: number) { return year === 1 ? "1 Year" : "3 Years"; }
function unitFor(row: RetailItem, option: string) {
  return option.startsWith("reservation_") ? option.endsWith("1y") ? "1 Year" : "3 Years" : row.unitOfMeasure;
}

export function page<T>(items: T[], a: Args) {
  if (a.cursor !== undefined && !/^\d{1,6}$/.test(a.cursor)) throw new InputError("Invalid catalog cursor.");
  const start = Number(a.cursor ?? 0), end = start + (a.limit ?? 50);
  if (start > items.length) throw new InputError("Catalog cursor out of range.");
  return { items: items.slice(start,end), nextCursor: end < items.length ? String(end) : null };
}

// Fetch a complete, SKU-scoped ladder. Region, SKU, and meter are rechecked
// independently so a truncated or mismatched response never becomes a price.
async function lookup(a: Args, anyRegion = false) {
  const { region, currency, sku, service } = a;
  market(region,currency);
  const id = escapeOData(sku);
  const scope = anyRegion ? "" : " and armRegionName eq '" + (region === "global" ? "Global" : region) + "'";
  const filter = "serviceName eq '" + escapeOData(service) + "'" + scope + " and (armSkuName eq '" + id + "' or skuName eq '" + id + "')";
  return queryPrices({ filter, currency, maxPages: 4, requireComplete: true }).catch(() => null);
}

type Result = Awaited<ReturnType<typeof lookup>>;
function choices(a: Args, data: NonNullable<Result>) {
  const { service, sku, meter, currency, region, purchaseOption = "payg" } = a;
  const model = models[purchaseOption];
  const byMeter = new Map<string, RetailItem[]>();
  const rows = data.items.filter(r => r.serviceName === service && r.currencyCode === currency &&
    r.armRegionName?.toLowerCase() === region && (r.armSkuName === sku || r.skuName === sku));
  for (const r of rows) {
    if (!r.meterId || meter && r.meterName !== meter || !r.unitOfMeasure || !r.skuName) continue;
    if (/low priority|spot[ _-]*(?:plus|\+)/i.test(r.meterName + " " + r.skuName)) continue;
    if (/spot/i.test(r.meterName + " " + r.skuName) !== (model === "spot")) continue;
    if (model.startsWith("ri-") ? r.type !== "Reservation" || r.reservationTerm !== term(model === "ri-1" ? 1 : 3) : r.type !== "Consumption") continue;
    const key = JSON.stringify([r.productName,r.meterId,r.meterName,r.skuName,r.unitOfMeasure]);
    const group = byMeter.get(key) ?? [];
    group.push(r);
    byMeter.set(key, group);
  }
  return [...byMeter.values()].flatMap(group => {
    const row = group[0];
    const tiers = retailTiers(group);
    if (!tiers.length || (model !== "payg" && tiers.length > 1)) return [];
    const unit = unitFor(row, purchaseOption);
    const hourly = /^1[ /]Hour$/i.test(row.unitOfMeasure);
    let book: PriceBook = { unit: hourly ? "hour" : "usage", usage: 1 };
    if (service === "Virtual Machines") {
      if (row.armSkuName !== sku) return [];
      const os = /windows/i.test(row.productName) ? "windows" : "linux";
      const requested = String(a.operatingSystem ?? os).toLowerCase();
      const commitment = model.startsWith("ri-") || model.startsWith("sp-");
      if (commitment ? os !== "linux" : requested !== os) return [];
      // A Windows commitment also needs its runtime licence. Never reuse
      // a Linux reservation as the entire Windows quote.
      const books = splitVmBooks(vmRetailRows(rows, sku, currency, region));
      book = requested === "windows" ? books.windows.standard : books.linux.standard;
    } else if (model.startsWith("sp-")) {
      if (!hourly) return [];
      const plans = validPlans(group.flatMap(item => item.savingsPlan ?? []));
      // SQL General Purpose Gen5 savings rates are per core even when PAYG
      // is per sized SKU. Reject inconsistent commitment ladders.
      const sized = row.serviceName === "SQL Database" && row.productName.endsWith("General Purpose - Compute Gen5")
        ? row.skuName.match(/^(\d+) vCore(?: Zone Redundancy)?$/) : null;
      for (const p of plans) {
        const value = p.retailPrice * (sized ? Number(sized[1]) : 1);
        if (sized && value > row.retailPrice) continue;
        if (p.term === term(1)) book.sp1 = value;
        if (p.term === term(3)) book.sp3 = value;
      }
    } else if (model === "ri-1") book.ri1 = tiers[0].price;
    else if (model === "ri-3") book.ri3 = tiers[0].price;
    else if (model === "spot") book.spot = tiers[0].price;
    else {
      book.payg = tiers[0].price;
      if (tiers.length > 1) book.tiers = tiers;
    }
    const value = modelRate(book, model);
    if (value === undefined || (!value && model !== "payg")) return [];
    const evidence = source(row.meterId, data.fetchedAt, data.source + " · " + row.productName.slice(0,120));
    return [{ book, model, row, unit, value, evidence, purchaseOption }];
  });
}

export async function rates(a: Args) {
  const { region, currency, service, sku } = a;
  const data = await lookup(a);
  const stale = data?.source === "stale";
  const found = !data || stale ? [] : choices(a,data);
  const alternatives: string[] = [];
  if (data && !stale && !found.length) {
    // Check the same SKU, meter, currency and term without selecting a new region.
    const other = await lookup(a,true);
    if (other && other.source !== "stale") {
      for (const { id } of REGIONS) {
        if (id !== region && choices({...a,region:id},other).length === 1) alternatives.push(id);
        if (alternatives.length === 8) break;
      }
    }
  }
  const { items, nextCursor } = page(found,a);
  return { region, currency, status: !data ? "unavailable" : stale ? "stale" : !found.length ? "unsupported" : found.length > 1 ? "ambiguous" : "matched",
    rates: items.map(({ book, row, unit, value, evidence, purchaseOption }) => ({
      meterId: row.meterId, service, sku, meter: row.meterName, unit, purchaseOption, source: evidence,
      // A tier ladder cannot be summarized by a single flat price.
      unitPrice: book.tiers ? null : rate(value), rateStatus: book.tiers ? "unavailable" : value ? "priced" : "included",
    })), alternatives, nextCursor };
}

export async function services({ quantities, currency, region }: Args): Promise<Breakdown> {
  const requested: Args[] = quantities.lines;
  const lines: Line[] = [], warnings: string[] = [];
  const keys = new Set(requested.map(item => JSON.stringify([item.service,item.sku,item.region ?? region])));
  if (keys.size > 20) throw new InputError("Split this estimate into groups of at most 20 regional SKUs.");
  if (new Set(requested.map(item => item.lineId)).size !== requested.length) throw new InputError("Choose a unique line ID for each service.");
  const fetched = new Map<string, Result>(), ladders = new Set<string>();
  for (const item of requested) {
    const a = { ...item, currency, region: item.region ?? region } as Args;
    const { service, sku, meter, unit, purchaseOption, lineId, operatingSystem } = a;
    if (service === "Virtual Machines" && (!/^Standard_/i.test(sku) || !/^(linux|windows)$/i.test(operatingSystem ?? ""))) {
      throw new InputError("For virtual machines use an ARM size and specify Linux or Windows.");
    }
    if (service !== "Virtual Machines" && operatingSystem) throw new InputError("Operating system applies only to Virtual Machines.");
    const key = JSON.stringify([service,sku,a.region]);
    if (!fetched.has(key)) fetched.set(key, await lookup(a));
    const data = fetched.get(key);
    const matches = !data || data.source === "stale" ? [] : choices(a,data).filter(choice => choice.unit === unit);
    const n = Number(a.quantity);
    if (!(n > 0) || n > 1e12 || decimal(n) !== a.quantity.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")) {
      throw new InputError("Choose a positive quantity within the supported meter precision.");
    }
    const missing = () => {
      const reason = !data || data.source === "stale" ? "No fresh Azure rate" : matches.length > 1 ? "Ambiguous meter" : "No exact usable meter with requested unit and term";
      warnings.push(lineId + " · " + reason);
      const line = engineLine(lines.length, service, sku, meter, a.region, unit, n, undefined, null, reason,
        source("meter-selection", new Date().toISOString(), "v1", "engine_rule"));
      lines.push({ ...line, lineId, purchaseOption });
    };
    if (matches.length !== 1) { missing(); continue; }
    const { book, model, value, evidence, row } = matches[0];
    const recurring = model.startsWith("ri-") || model.startsWith("sp-");
    const hourly = book.unit === "hour" && !model.startsWith("ri-");
    if ((!hourly && a.hoursPerMonth !== undefined) || hourly && !a.hoursPerMonth && !recurring) {
      throw new InputError("Provide hoursPerMonth for hourly meters only. Reservations are billed by term.");
    }
    const hours = a.hoursPerMonth ?? 730;
    const billed = hourly ? n * billedHours(model, hours) : n;
    const meterKey = a.region + ":" + row.meterId;
    if (book.tiers && ladders.has(meterKey)) throw new InputError("Combine repeated tiered meter usage before pricing.");
    if (book.tiers) ladders.add(meterKey);
    const bill = book.tiers ? { ...book, usage: billed } : book;
    const cost = costBook(bill, model, hours, book.tiers ? 1 : n, "monthly");
    if (cost.unpriced) { missing(); continue; }
    const formula = book.tiers ? decimal(billed) + " units at tiers " + book.tiers.map(t => t.minimum + "+ @ " + decimal(t.price)).join(", ") :
      decimal(billed) + " × " + decimal(value) + (model.startsWith("ri-") ? " ÷ " + (model === "ri-1" ? 12 : 36) + " months" : "") +
      (recurring && book.commitmentLicenseHourly ? " + licence " + n + " × " + hours + " h × " + decimal(book.commitmentLicenseHourly) : "");
    const line = engineLine(lines.length, service, sku, meter, a.region, unit, n, book.tiers ? undefined : value, cost.listMonthly, formula, evidence);
    lines.push({ ...line, lineId, purchaseOption, billedQuantity: decimal(billed) });
  }
  return { lines, assumptions: ["Quantity counts published meter units. Enter the number of packs for a block meter. Reservations use monthly payments. Savings plans cover 730 committed hours."],
    exclusions: ["Only the selected meters are included."], warnings };
}
