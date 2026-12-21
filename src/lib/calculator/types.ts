import type { RetailItem } from "../azure/client";
import type { PlanOption } from "../commitment-plan";
import type { PriceTier } from "../pricing/types";

export type MeterFilters = Partial<Record<"productName" | "armSkuName" | "skuName" | "meterName", string>>;
export type Lookup = (serviceName: string, filters?: MeterFilters, scope?: "global" | "Intercontinental") => Promise<RetailItem[]>;

/** List amounts in the requested currency for the entire line per month, before any agreement adjustment. */
export type RatePart = {
  label: string;
  payg: number;
  ri1?: number;
  ri3?: number;
  sp1?: number;
  sp3?: number;
  flexible?: boolean;
  spot?: number;
  /** For charges with a shared monthly allowance within this estimate. */
  pool?: { meter: string; units: number; tiers: PriceTier[] };
  /** An alternative export can still label an individual service as PAYG. */
  exportedPayg?: PlanOption[];
};

export type Quote = {
  parts: RatePart[];
  currency: string;
  source: "live" | "cache" | "stale" | "workbook";
  fetchedAt: string;
};
export type QuoteState = { quote?: Quote; error?: string };
export type Terms = { customer: string; agreement: string; discountPct: number; discountCommitments: boolean };
export type Scenario = {
  model: PlanOption;
  list: number | null;
  monthly: number | null;
  saving: number | null;
  covered: number;
  eligible: number;
};
export type Comparison = {
  basis?: { files: Partial<Record<PlanOption, string>>; applyDiscount: boolean };
  terms: Terms;
  scenarios: Scenario[];
  lines: { state: QuoteState; scenarios: Scenario[] }[];
};

export class RateError extends Error {}
