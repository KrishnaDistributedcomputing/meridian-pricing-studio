import { unitsPerUsd } from "@/lib/azure/resolve";
import type { CurrencyCode } from "@/lib/pricing/types";
import "server-only";
import { randomUUID } from "node:crypto";
import { queryPrices } from "@/lib/azure/client";
import { costSheet } from "@/lib/pricing/engine";
import { blankDocument, type BomLine, type PriceBook } from "@/lib/pricing/types";
import { sanitizeDocument } from "@/lib/sheets";
import {
  calculateFabric, fabricQuoteScope, incompleteFabricMessage, isFabricCurrency, isFabricRegion, missingProPrice, PLANS, requiredFabricMeters, validFabricPrice,
  type FabricInput, type FabricLine, type FabricRateKey, type FabricRates,
} from "./engine";

const serviceName = "Microsoft Fabric";
const ttlMs = 6 * 60 * 60 * 1000;
type Meter = { productName: string; meterName: string; unit: "1 Hour" | "1 GB/Month"; term?: "1 Year" | "3 Years" };
const storage = (meterName: string): Meter => ({ productName: "OneLake", meterName, unit: "1 GB/Month" });

// Match the published meter names exactly, including the casing of the BCDR tiers.
// Workload allocation and on-demand CU meters are separate from the provisioned pool.
const meters: Record<FabricRateKey, Meter> = {
  payg: { productName: "Fabric Capacity", meterName: "Compute Pool Capacity Usage CU", unit: "1 Hour" },
  ri1: { productName: "Fabric Capacity Reservation", meterName: "Fabric Capacity CU", unit: "1 Hour", term: "1 Year" },
  ri3: { productName: "Fabric Capacity Reservation", meterName: "Fabric Capacity CU", unit: "1 Hour", term: "3 Years" },
  spark: { productName: "Fabric Capacity", meterName: "autoscale for Spark Capacity Usage CU", unit: "1 Hour" },
  hot: storage("OneLake Storage Hot Data Stored"),
  cool: storage("OneLake Storage Cool Data Stored"),
  cold: storage("OneLake Storage Cold Data Stored"),
  hotDr: storage("OneLake BCDR Storage Hot Data Stored"),
  coolDr: storage("Onelake BCDR Storage Cool Data Stored"),
  coldDr: storage("Onelake BCDR Storage Cold Data Stored"),
  cache: storage("OneLake Cache Data Stored"),
};
const keys = Object.keys(meters) as FabricRateKey[];

export class IncompleteFabricRates extends Error {
  constructor(region: string) { super(incompleteFabricMessage(region)); }
}

export async function fabricRates(region: string, requireLive = false, query = queryPrices, currency:CurrencyCode = "USD"): Promise<FabricRates> {
  if (!isFabricRegion(region)) throw new Error("Unsupported Fabric region.");
  if(!isFabricCurrency(currency)) throw new Error("Unsupported Fabric currency.");
  const { items, source, fetchedAt } = await query({
    filter: `serviceName eq 'Microsoft Fabric' and armRegionName eq '${region}'`,
    currency, maxPages: 2, ttlMs,
  });
  if (source === "stale" || (requireLive && source !== "live") ||
      !Number.isFinite(Date.parse(fetchedAt)) || Date.parse(fetchedAt) + ttlMs <= Date.now()) {
    throw new Error("Current Fabric rates are required.");
  }
  const rates = {} as Record<FabricRateKey, number | null>;
  for (const key of keys) {
    const meter = meters[key];
    const rows = items.filter(row => row.serviceName === serviceName && row.armRegionName === region &&
      row.currencyCode === currency && row.productName === meter.productName && row.meterName === meter.meterName &&
      row.unitOfMeasure === meter.unit && row.type === (meter.term ? "Reservation" : "Consumption") &&
      row.reservationTerm === meter.term);
    rates[key] = rows.length === 1 && rows[0].tierMinimumUnits === 0 && validFabricPrice(rows[0].retailPrice)
      ? rows[0].retailPrice : null;
  }
  if (rates.payg === null) throw new IncompleteFabricRates(region);
  const card = { ...rates, payg:rates.payg, region, pricedAt:fetchedAt, source };
  if(currency==="USD") return card;
  // Only the editable Pro and external assumptions use the portal's retail ratio.
  // Every Azure charge above comes from the selected currency's own meter.
  const fx=await unitsPerUsd(currency,query);
  if(fx.source==="unavailable" || !validFabricPrice(fx.unitsPerUsd)) throw new Error("Conversion unavailable.");
  return {...card, currency, unitsPerUsd:fx.unitsPerUsd};
}

// The browser's rates are only used for comparison. No rate from this object is persisted.
export function validReviewedRates(value: unknown): value is FabricRates {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rates = value as FabricRates;
  return isFabricRegion(rates.region) && (rates.source === "cache" || rates.source === "live") &&
    typeof rates.pricedAt === "string" && Number.isFinite(Date.parse(rates.pricedAt)) &&
    Object.keys(rates).every(k=>Object.hasOwn(meters,k) || ["region","source","pricedAt","currency","unitsPerUsd"].includes(k)) &&
    (rates.currency===undefined ? rates.unitsPerUsd===undefined :
      isFabricCurrency(rates.currency) && (rates.currency==="USD" ? rates.unitsPerUsd===undefined || rates.unitsPerUsd===1 : validFabricPrice(rates.unitsPerUsd))) &&
    validFabricPrice(rates.payg) &&
    keys.every(key => rates[key] === null || validFabricPrice(rates[key]));
}

export function reviewedRatesMatch(input: FabricInput, expected: FabricRates, current: FabricRates) {
  if (input.region !== current.region || expected.region !== current.region) return false;
  if((input.currency??"USD")!==(current.currency??"USD") || (expected.currency??"USD")!==(current.currency??"USD")) return false;
  return requiredFabricMeters(input).every(key => validFabricPrice(current[key]) && expected[key] === current[key]);
}

function toSheetLine(input: FabricInput, rates: FabricRates, line: FabricLine): BomLine {
  const { key, label, quantity, rate } = line;
  const currency = input.currency ?? "USD";
  const common = {
    id: randomUUID(), role: label, notes: "Original estimate · " + line.formula, sku: null, components: [],
    pricedCurrency: currency, riBilling: "monthly" as const, hybridBenefit: null,
  };
  if (key === "pro" || key === "extra") {
    return {
      ...common, kind: "snapshot", serviceName: label, serviceFamily: "Other", group: "Budget assumptions",
      region: "global", quantity, hoursPerMonth: 0, model: "payg", spec: "User estimate · " + line.formula,
      prices: { standard: { unit: "month", payg: rate } }, priceSource: "snapshot", pricedAt: null,
      draft: { fabricAssumption: key, usdRate: rate / (rates.unitsPerUsd ?? 1) },
    };
  }

  const { productName, meterName, unit } = meters[key];
  const byGb = unit === "1 GB/Month";
  const model = key === "ri1" ? "ri-1" : key === "ri3" ? "ri-3" : "payg";
  // Keep GB in usage, since a sheet caps resource quantity at 100,000.
  const usage = byGb ? quantity : 1;
  const count = byGb ? 1 : quantity;
  const hoursPerMonth = key === "spark" ? 1 : byGb ? 0 : input.hours;
  // The sheet compares commitments against running the same CU pool for the selected hours.
  const standard: PriceBook = key === "ri1" || key === "ri3"
    ? { unit: "hour", [key]: rate, payg: rates.payg }
    : byGb ? { unit: "month", payg: rate, usage } : { unit: "hour", payg: rate };
  return {
    ...common, kind: "meter", serviceName, serviceFamily: "Data", group: byGb ? "OneLake" : "Fabric capacity",
    region: input.region, quantity: count, hoursPerMonth, model, spec: meterName + " · " + unit,
    prices: { standard }, priceSource: rates.source, pricedAt: rates.pricedAt,
    draft: {
      kind: "meter", serviceName, productName, meterName, region: input.region, usage,
      quantity: count, hoursPerMonth, role: label, model, riBilling: "monthly",
    },
  };
}

export function fabricDocument(input: FabricInput, rates: FabricRates, name: string) {
  const result = calculateFabric(input, rates);
  if (result.unpricedSeats) throw new Error(missingProPrice);
  const currency=result.currency;
  if(currency!=="USD" && !validFabricPrice(rates.unitsPerUsd)) throw new Error("Conversion unavailable.");
  const document = sanitizeDocument(blankDocument({
    name, currency, unitsPerUsd:rates.unitsPerUsd??1, fxSource:currency==="USD"?"identity":"live", defaultRegion: input.region, projectName: serviceName,
    notes: [
      `Original estimate · Microsoft Fabric F${input.cu} · ${PLANS[input.plan]} · ${input.hours} active hours per month`,
      `OneLake BCDR ${input.bcdr ? "included" : "excluded"} · Spark autoscale ${input.spark} CU-hours per month`,
      `Authors ${input.authors} (${input.coveredAuthors} already licensed) · Viewers ${input.viewers} (${input.coveredViewers} already licensed)`,
      `Power BI Pro · ${result.seats} additional seats at ${currency} ${input.pro} per month each. External services · ${currency} ${input.extra} per month.`,
      "Seat prices and external services are budget assumptions and stay fixed during Azure price reviews.",
      fabricQuoteScope(input),
    ].join("\n"),
    items: result.lines.map(line => toSheetLine(input, rates, line)),
  }));
  const cost = costSheet(document);
  const equal = (a: number, b: number) => Math.abs(a - b) < 0.000001;
  if (cost.unpricedCount || cost.lines.length !== result.lines.length ||
      !equal(cost.monthly, result.monthly) || !equal(cost.annual, result.annual) ||
      cost.lines.some((line, index) => !equal(line.monthly, result.lines[index].monthly))) {
    throw new Error("The saved Fabric breakdown differs from the reviewed quote.");
  }
  return document;
}
