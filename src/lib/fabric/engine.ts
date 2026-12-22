import { CURRENCIES, type CurrencyCode } from "../pricing/types";
import { stableTotal } from "../money-precision";
import { REGIONS, regionLabel, regionsByGeography } from "../azure/regions";
import { fabricRegionReview } from "./regions";

// Look up every commercial region. Price only the meters available there.
export const FABRIC_REGIONS = REGIONS.filter(region => region.id !== "global").map(region => region.id);
export const fabricGroups = regionsByGeography().filter(group => group.geography !== "Global");
export function incompleteFabricMessage(region: string) {
  return `The Fabric rate card for ${regionLabel(region)} is incomplete. A verified regional capacity price is required. Choose a different region or refresh prices.`;
}
// https://learn.microsoft.com/en-us/fabric/enterprise/plan-capacity
export const SKUS = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192];
export const PLANS = { payg: "Pay as you go", "ri-1": "1-year reservation", "ri-3": "3-year reservation" } as const;
export function isFabricCurrency(value:unknown):value is CurrencyCode {
  return CURRENCIES.some(code=>code===value);
}
export type FabricInput = {
  currency?: CurrencyCode;
  region: string; cu: number; hours: number; plan: keyof typeof PLANS;
  hot: number; cool: number; cold: number; cache: number; bcdr: boolean; spark: number;
  authors: number; viewers: number; coveredAuthors: number; coveredViewers: number; pro: number; extra: number;
};
// A zero seat price can be used for planning. It is a complete quote only
// when existing coverage and the capacity tier cover everyone who needs Pro.
export function fabricAccess(input: FabricInput) {
  const publishers = input.authors - input.coveredAuthors;
  const viewers = input.cu >= 64 ? 0 : input.viewers - input.coveredViewers;
  const seats = publishers + viewers;
  return { publishers, viewers, seats, unpricedSeats: input.pro === 0 ? seats : 0 };
}
export const missingProPrice = "Enter a Power BI Pro seat price above zero or update existing license coverage before saving or exporting.";

// Keep the scope with exported and saved estimates, even after a sheet is
// copied to another region. Retail prices alone cannot confirm eligibility.
export function fabricQuoteScope(input: FabricInput) {
  const { pair, pairedWorkloads, workloads } = fabricRegionReview(input.region);
  const notes = [`Original region · ${regionLabel(input.region)}.`];
  if (workloads === "power-bi-only") notes.push("Microsoft lists Power BI only here. Treat the full design as a price comparison.");
  if (workloads === "unlisted") notes.push("Microsoft has not listed full Fabric support here. Confirm workload availability.");
  if (input.cu >= 512) notes.push(`Verify F${input.cu} availability and regional subscription quota before purchase.`);
  if (input.bcdr) notes.push(pairedWorkloads && pair
    ? `Confirm OneLake replication to ${regionLabel(pair)} for each workspace.`
    : "BCDR price comparison only. No supported OneLake pair confirmed. Plan an independent recovery copy.");
  notes.push("One shared capacity. Budget separately for dedicated monitoring capacity, on-demand usage, overage and pause settlement.");
  return notes.join(" ");
}
export type FabricRateKey = "payg" | "ri1" | "ri3" | "hot" | "cool" | "cold" | "hotDr" | "coolDr" | "coldDr" | "cache" | "spark";
// Every quote compares against the hourly pool. Other meters are required
// only when the workload uses them. A missing price must never become zero.
export type FabricRates = Record<FabricRateKey, number | null> & { currency?: CurrencyCode; unitsPerUsd?: number; payg: number; region: string; source: "live" | "cache"; pricedAt: string };
export const fabricRateLabels: Record<FabricRateKey,string> = {
  payg: PLANS.payg, ri1: PLANS["ri-1"], ri3: PLANS["ri-3"], spark: "Spark autoscale",
  hot: "hot storage", cool: "cool storage", cold: "cold storage", cache: "KQL cache",
  hotDr: "hot BCDR", coolDr: "cool BCDR", coldDr: "cold BCDR",
};
export const planKeys = { payg: "payg", "ri-1": "ri1", "ri-3": "ri3" } as const;
export function validFabricPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
export function requiredFabricMeters(input: FabricInput) {
  const keys: FabricRateKey[] = ["payg"];
  if (input.plan !== "payg") keys.push(planKeys[input.plan]);
  for (const tier of ["hot", "cool", "cold"] as const) {
    if (!input[tier]) continue;
    // The UI splits each protected tier into base storage and DR uplift.
    keys.push(tier);
    if (input.bcdr) keys.push(`${tier}Dr`);
  }
  if (input.cache) keys.push("cache");
  if (input.spark) keys.push("spark");
  return keys;
}
export function missingFabricRates(rates: FabricRates, input?: FabricInput) {
  const keys = input ? requiredFabricMeters(input) : Object.keys(fabricRateLabels) as FabricRateKey[];
  return keys.filter(key => !validFabricPrice(rates[key])).map(key => fabricRateLabels[key]);
}
export type FabricLine = {
  key: FabricRateKey | "pro" | "extra"; label: string; quantity: number; rate: number; monthly: number; formula: string;
};

export const pilot: FabricInput = {
  region: "canadacentral", cu: 4, hours: 176, plan: "payg",
  hot: 500, cool: 0, cold: 0, cache: 0, bcdr: false, spark: 0,
  authors: 2, viewers: 8, coveredAuthors: 0, coveredViewers: 0, pro: 14, extra: 0,
};
export const scenarios = [
  { label: "Pilot", input: pilot },
  { label: "Department", input: { ...pilot, cu: 16, hours: 730, hot: 3000, cool: 1000, authors: 5, viewers: 45 } },
  { label: "Enterprise", input: { ...pilot, cu: 64, hours: 730, hot: 15000, cool: 5000, cold: 5000, authors: 25, viewers: 475, bcdr: true } },
];

export function isFabricRegion(s: unknown): s is string {
  return typeof s === "string" && FABRIC_REGIONS.some(id => id === s);
}
// Distinguish omitted parameters (the pilot) from a broken or ambiguous link.
// Never price an invalid URL region using a different region as a fallback.
export function fabricRegionFromUrl(query: URLSearchParams) {
  const values = query.getAll("region");
  if (!values.length) return pilot.region;
  const id = values[0].trim().toLowerCase();
  return values.length === 1 && isFabricRegion(id) ? id : "";
}

export const limits = {
  hours: 744, hot: 100_000_000, cool: 100_000_000, cold: 100_000_000, cache: 100_000_000,
  spark: 100_000, authors: 50_000, viewers: 50_000, coveredAuthors: 50_000, coveredViewers: 50_000,
  pro: 1_000_000, extra: 100_000_000,
};
export function validFabricInput(s: unknown): s is FabricInput {
  if (!s || typeof s !== "object" || Array.isArray(s)) return false;
  const v = s as FabricInput;
  return Object.keys(s).every(key => key==="currency" || Object.hasOwn(pilot, key)) &&
    (v.currency===undefined || isFabricCurrency(v.currency)) &&
    isFabricRegion(v.region) && SKUS.includes(v.cu) && typeof v.plan === "string" && Object.hasOwn(PLANS, v.plan) &&
    typeof v.bcdr === "boolean" && (Object.keys(limits) as (keyof typeof limits)[]).every(key => {
      const value = v[key];
      return Number.isFinite(value) && value >= 0 && value <= limits[key] &&
        (key === "pro" || key === "extra" ? Number(value.toFixed(2)) === value : Number.isInteger(value));
    }) && v.coveredAuthors <= v.authors && v.coveredViewers <= v.viewers;
}

const decimal = new Intl.NumberFormat("en-US", {maximumFractionDigits: 8});
const n = (v: number) => decimal.format(v);

// One provisioned pool. The workload "Capacity Usage CU" breakdown apportions
// this charge. Only separately metered autoscale is added outside the pool.
export function calculateFabric(i: FabricInput, r: FabricRates) {
  if (!validFabricInput(i) || i.region !== r.region) throw new Error("Check Fabric inputs and region.");
  const currency=i.currency ?? "USD";
  if(currency!==(r.currency ?? "USD")) throw new Error("Check Fabric rate currency.");
  const unit = currency+" ";
  const price = (key: FabricRateKey) => {
    const value = r[key];
    if (!validFabricPrice(value)) throw new Error("Missing Fabric price for "+fabricRateLabels[key]+".");
    return value;
  };
  const lines: FabricLine[] = [];
  const add = (key: FabricLine["key"], label: string, quantity: number, rate: number, formula: string, monthly = quantity * rate) => {
    if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(monthly)) throw new Error("Invalid Fabric price.");
    lines.push({key, label, quantity, rate, formula, monthly});
    return monthly;
  };
  const alternatives = {
    payg: i.cu * i.hours * price("payg"),
    "ri-1": validFabricPrice(r.ri1) ? i.cu * r.ri1 / 12 : null,
    "ri-3": validFabricPrice(r.ri3) ? i.cu * r.ri3 / 36 : null,
  };
  const term = i.plan === "ri-1" ? 12 : i.plan === "ri-3" ? 36 : 0;
  const key = planKeys[i.plan];
  const capacityRate = price(key);
  const pool = add(key, "F" + i.cu + " shared capacity", i.cu, capacityRate,
    n(i.cu) + " CU × " + (term ? unit + n(capacityRate) + " ÷ " + term + " months" : n(i.hours) + " h × "+unit + n(r.payg) + "/CU-h"),
    term ? i.cu * capacityRate / term : alternatives.payg);
  const spark = i.spark ? add("spark", "Spark autoscale", i.spark, price("spark"), n(i.spark) + " CU-h × "+unit + n(price("spark"))) : 0;
  let storage = 0, dr = 0;
  for (const tier of ["hot", "cool", "cold", "cache"] as const) {
    if (!i[tier]) continue;
    const protect = i.bcdr && tier !== "cache";
    const id: FabricRateKey = protect ? `${tier}Dr` : tier;
    const rate = price(id);
    const base = i[tier] * price(tier);
    const amount = add(id, "OneLake " + tier + (protect ? " · BCDR" : ""), i[tier], rate,
      n(i[tier]) + " GB × "+unit + n(rate) + "/GB-month");
    storage += base;
    dr += amount - base;
  }
  const access = fabricAccess(i);
  const licenses = add("pro", "Power BI Pro", access.seats, i.pro, access.unpricedSeats
    ? n(access.seats) + " new seats excluded pending a price"
    : n(access.seats) + " new seats × "+unit + n(i.pro) + "/month");
  if (i.extra) add("extra", "External services", 1, i.extra, "Monthly budget · "+unit + n(i.extra));
  const monthly = stableTotal(lines.reduce((sum, line) => sum + line.monthly, 0));
  return {
    currency, lines, monthly, annual: stableTotal(monthly * 12), capacity: pool + spark, storage, dr, licenses, ...access,
    alternatives, commitment: term ? i.cu * capacityRate : 0, term, pool, spark,
  };
}
