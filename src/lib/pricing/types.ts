export const HOURS_PER_MONTH = 730;
export const HOURS_PER_YEAR = 8760;
export const HOURS_PER_THREE_YEARS = 26280;

export const CURRENCIES = ["USD", "CAD", "EUR", "GBP", "AUD", "JPY", "INR", "CHF", "BRL", "SGD", "SEK", "NOK", "NZD"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export type PricingModel = "payg" | "ri-1m" | "ri-1" | "ri-3" | "sp-1" | "sp-3" | "spot" | "low";
export type RiBilling = "monthly" | "upfront";
export type SupportPlan = "basic" | "developer" | "standard" | "professional-direct";
export type PriceSource = "live" | "cache" | "stale" | "reference" | "snapshot" | "unpriced";
export type FxSource = "live" | "identity" | "unavailable";

export const SUPPORT_MONTHLY_USD: Record<SupportPlan, number> = {
  basic: 0,
  developer: 29,
  standard: 100,
  "professional-direct": 1000,
};

export const SUPPORT_LABEL: Record<SupportPlan, string> = {
  basic: "Basic",
  developer: "Developer",
  standard: "Standard",
  "professional-direct": "Professional Direct",
};

export const MODEL_LABEL: Record<PricingModel, string> = {
  payg: "Pay as you go",
  "ri-1m": "1 month reserved",
  "ri-1": "1 year reserved",
  "ri-3": "3 year reserved",
  "sp-1": "1 year savings plan",
  "sp-3": "3 year savings plan",
  spot: "Spot",
  low: "Low priority",
};

export const MODEL_SHORT: Record<PricingModel, string> = {
  payg: "Pay as you go",
  "ri-1m": "1-month reservation",
  "ri-1": "1-year RI",
  "ri-3": "3-year RI",
  "sp-1": "1-year savings plan",
  "sp-3": "3-year savings plan",
  spot: "Spot",
  low: "Low priority",
};

export type PriceTier = { minimum: number; price: number };

/** Rates for a single billable component. RI values are full-term commitments, not hourly rates. */
export type PriceBook = {
  unit: "hour" | "month" | "day" | "usage";
  payg?: number;
  spot?: number;
  low?: number;
  sp1?: number;
  sp3?: number;
  /** Windows Server fee for actual runtime. PAYG already includes it. */
  commitmentLicenseHourly?: number;
  /** One-month reservation (Foundry provisioned throughput), as a full-term commitment. */
  rim?: number;
  ri1?: number;
  ri3?: number;
  tiers?: PriceTier[];
  /** Usage in meter units before quantity (GB, thousands of tokens, packs of 10,000). */
  usage?: number;
};

export type PriceSet = {
  standard: PriceBook;
  /** Base compute with Windows or SQL license removed. */
  ahb?: PriceBook;
  devtest?: PriceBook;
};

export type BomComponent = {
  id: string;
  label: string;
  serviceName: string;
  spec: string;
  prices: PriceSet;
  quantity: number;
  hoursPerMonth: number;
  model: PricingModel;
  riBilling: RiBilling;
  followParent: boolean;
  /** Billed once for each of the line's units (a per-VM fee), so it scales when the line's quantity changes. */
  perUnit?: boolean;
};

export type BomLine = {
  id: string;
  kind: string;
  serviceName: string;
  serviceFamily: string;
  role: string;
  /** Original template role. Keep the link to the architecture when the editable role changes. */
  architectureRole?: string;
  group: string;
  notes: string;
  region: string;
  quantity: number;
  hoursPerMonth: number;
  model: PricingModel;
  riBilling: RiBilling;
  hybridBenefit: boolean | null;
  spec: string;
  sku: string | null;
  prices: PriceSet;
  components: BomComponent[];
  pricedCurrency: string;
  priceSource: PriceSource;
  pricedAt: string | null;
  draft: Record<string, unknown>;
  /** FinOps tagging. Optional so sheets saved before these fields still load. */
  environment?: Environment;
  costCenter?: string;
  owner?: string;
  /** AKS: share of this line's cost per team or namespace, in percent. What is left goes to the owner. */
  teamSplit?: { team: string; pct: number }[];
};

export const ENVIRONMENTS = ["production", "nonproduction", "shared"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export const ENVIRONMENT_LABEL: Record<Environment, string> = {
  production: "Production",
  nonproduction: "Non-production",
  shared: "Shared platform",
};

/** A workload group (the line's group tag) that moves to Azure in a given month. */
export type MigrationWave = {
  group: string;
  /** Months after the plan start when the first resources go live (0 = first month). */
  startOffset: number;
  /** Months to reach full run rate once the wave starts (1 = all at once). */
  rampMonths: number;
};

/**
 * Inputs for return on investment, laid out like a cloud migration business case:
 * the full cost of staying (TCO by category), the one-time cost of moving, and benefits kept apart from savings.
 * Money is in the sheet currency; monthly unless named otherwise.
 */
export type RoiInputs = {
  /** Today: servers, storage and network hardware (depreciation or lease) and its maintenance. */
  currentInfra: number;
  /** Today: datacenter space, power, cooling and hosting fees. */
  currentFacilities: number;
  /** Today: software licences and vendor support. */
  currentLicensing: number;
  /** Today: staff time to run the estate (fully loaded). */
  currentOps: number;
  /** After the move: staff time to run the workload in Azure. */
  azureOps: number;
  /** One-time: migration work, partner fees, training and testing. */
  oneTimeCost: number;
  /** Months both estates run side by side while the move happens, paying for both. */
  overlapMonths: number;
  /** Hardware refresh the move avoids, one-time. */
  refreshAvoided: number;
  /** Month (1–60) in which that refresh would have been paid. */
  refreshMonth: number;
  /** Soft benefits a month: productivity, agility, revenue. Not savings, so they are risk-adjusted. */
  monthlyBenefit: number;
  /** How much of the soft benefits to count, percent. */
  benefitConfidencePct: number;
  /** Yearly discount rate (cost of capital) for net present value, percent. */
  discountPct: number;
};

export const ROI_HOSTING = ["onprem", "colo", "cloud", "hosted"] as const;
export type RoiHosting = (typeof ROI_HOSTING)[number];
export const ROI_APPROACH = ["rehost", "replatform", "refactor"] as const;
export type RoiApproach = (typeof ROI_APPROACH)[number];

/** What people choose in the ROI calculator. The engine turns these into RoiInputs with typical figures. */
export type RoiChoices = {
  /** What the workload costs to run today, all in, a month. */
  currentMonthly: number;
  hosting: RoiHosting;
  approach: RoiApproach;
  /** One-time move cost typed in; null uses the typical figure for the approach. */
  oneTimeCost: number | null;
  overlapMonths: number;
  /** Share of today's operations staff cost no longer needed in Azure, percent. */
  opsSavingPct: number;
  /** Year (1–3) a hardware refresh would fall due; 0 for none. */
  refreshYear: number;
  /** Refresh amount typed in; null uses the typical figure. */
  refreshCost: number | null;
  /** Soft benefits as a share of today's cost, percent. */
  benefitPct: number;
  benefitConfidencePct: number;
  discountPct: number;
};

export type FinopsPlan = {
  /** Monthly budget in the sheet currency. 0 means no budget is set. */
  monthlyBudget: number;
  /** Percentage of budget that raises an alert, like an Azure budget action group. */
  alertPct: number;
  /** First month of the plan, YYYY-MM. */
  startMonth: string;
  horizonMonths: number;
  /** Expected organic growth in consumption per year, percent. */
  growthPctPerYear: number;
  waves: MigrationWave[];
  /** Return on investment inputs; absent until someone fills them in. */
  roi?: RoiChoices;
  /** Unit economics: the business measure cost is divided by, such as "active users" or "orders". */
  unitName: string;
  /** How many of that unit the workload serves in a month at full run rate. 0 means not set. */
  unitsPerMonth: number;
};

export type EstimateDocument = {
  version: 1;
  name: string;
  /** Template whose component map is linked to this sheet. */
  architectureId?: string;
  /** Links the sheet to a centrally configured customer; its name and terms come from that record. */
  clientId?: string;
  clientName: string;
  projectName: string;
  /** Tags for filtering. A partner tags customer, business unit and department; a business, business unit (the linked record) and department. */
  businessUnit?: string;
  department?: string;
  notes: string;
  currency: CurrencyCode;
  defaultRegion: string;
  eaDiscountPct: number;
  devTest: boolean;
  hybridBenefit: boolean;
  supportPlan: SupportPlan;
  /** How many units of `currency` equal 1 US dollar. */
  unitsPerUsd: number;
  fxSource: FxSource;
  items: BomLine[];
  finops?: FinopsPlan;
};

/** Amount due at the start of each term after any agreement discount. */
export type UpfrontTerm = { months: 1 | 12 | 36; amount: number };

export type LineCost = {
  upfrontTerms?: UpfrontTerm[];
  /** Recurring commitment payments, excluding runtime licences and usage. */
  fixedMonthly?: number;
  missingPayg?: boolean;
  missingCompute?: boolean;
  upfront: number;
  monthly: number;
  annual: number;
  tco3y: number;
  listUpfront: number;
  listMonthly: number;
  listAnnual: number;
  amortizedMonthly: number;
  paygMonthly: number;
  savingsPct: number | null;
  unpriced: boolean;
};

export type FamilyRollup = {
  family: string;
  monthly: number;
  amortizedMonthly: number;
  annual: number;
  upfront: number;
};

export type SheetCost = {
  upfront: number;
  monthly: number;
  annual: number;
  tco3y: number;
  listMonthly: number;
  listUpfront: number;
  listAnnual: number;
  eaSavingsMonthly: number;
  eaSavingsUpfront: number;
  supportMonthly: number;
  /** An unconverted paid support plan is excluded and counted as an unpriced charge. */
  supportUnavailable?: boolean;
  paygMonthly: number;
  savingsVsPaygPct: number | null;
  unpricedCount: number;
  lines: LineCost[];
  byFamily: FamilyRollup[];
};

export function emptyBook(unit: PriceBook["unit"] = "hour"): PriceBook {
  return { unit };
}

export function emptyPrices(): PriceSet {
  return { standard: emptyBook() };
}

export function blankDocument(partial?: Partial<EstimateDocument>): EstimateDocument {
  return {
    version: 1,
    name: partial?.name ?? "Untitled what-if sheet",
    ...(partial?.architectureId ? { architectureId: partial.architectureId } : {}),
    clientName: partial?.clientName ?? "",
    projectName: partial?.projectName ?? "",
    notes: partial?.notes ?? "",
    currency: partial?.currency ?? "USD",
    defaultRegion: partial?.defaultRegion ?? "canadacentral",
    eaDiscountPct: partial?.eaDiscountPct ?? 0,
    devTest: partial?.devTest ?? false,
    hybridBenefit: partial?.hybridBenefit ?? false,
    supportPlan: partial?.supportPlan ?? "basic",
    unitsPerUsd: partial?.unitsPerUsd ?? 1,
    fxSource: partial?.fxSource ?? "identity",
    items: partial?.items ?? [],
  };
}
