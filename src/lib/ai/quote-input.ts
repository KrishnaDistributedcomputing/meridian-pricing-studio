import { REGIONS } from "../azure/regions";
import { CURRENCIES, type CurrencyCode } from "../pricing/types";
import { amount, tokenTotals, AI_MODELS, MIN_CACHE_TOKENS, WORKLOAD_PRESETS, parseAiDiscount, type AiCost, type AiWorkload } from "./cost";

export type AiQuoteInput = {
  presetId: string;
  modelId: string;
  embeddingId: string;
  region: string;
  /** Legacy saved quotes used USD for every region and no discount. */
  currency?: CurrencyCode;
  discountPct?: number;
  workload: AiWorkload;
};

export const OPTIONS = {
  requestsPerDay: [100, 500, 1000, 5000, 10000, 50000, 100000, 500000, 1000000],
  // Keep the usual 22- and 30-day schedules while supporting pilots and exact months.
  daysPerMonth: Array.from({ length: 31 }, (_, index) => index + 1),
  inputTokens: [250, 500, 600, 1000, 1500, 2000, 4000, 8000, 12000, 16000, 32000, 64000],
  outputTokens: [60, 100, 250, 400, 500, 600, 1000, 1500, 2000, 4000],
  cachedPct: [0, 10, 20, 30, 40, 50, 70],
  batchPct: [0, 25, 30, 50, 75, 100],
  embeddingTokens: [0, 25, 50, 100, 250, 500, 1000, 2000, 4000, 8000],
};

// Both custom quantities and presets use the same server-enforced limits.
// Keep some uncached input for the standard token rate used in comparisons.
export const aiBounds: Record<keyof AiWorkload, [number, number]> = {
  requestsPerDay: [1, 1_000_000], daysPerMonth: [1, 31],
  inputTokens: [1, 64_000], outputTokens: [1, 4_000],
  cachedPct: [0, 99], batchPct: [0, 100], embeddingTokens: [0, 8_000],
};

export function validAiQuantity(key: keyof AiWorkload, n: number) {
  const [min, max] = aiBounds[key];
  return Number.isSafeInteger(n) && n >= min && n <= max;
}

/** Validate both new workload inputs and the original settings of a saved quote. */
export function quoteInput(raw: unknown): AiQuoteInput | null {
  if (!raw || typeof raw !== "object") return null;
  const { presetId, modelId, embeddingId, region, currency = "USD", discountPct = 0, workload } = raw as AiQuoteInput;
  const preset = WORKLOAD_PRESETS.find(item => item.id === presetId);
  if (!preset || !AI_MODELS.some(item => item.kind === "chat" && item.id === modelId)
      || !AI_MODELS.some(item => item.kind === "embedding" && item.id === embeddingId)
      || !REGIONS.some(item => item.id !== "global" && item.id === region)
      || !CURRENCIES.includes(currency) || !Number.isFinite(discountPct) || parseAiDiscount(String(discountPct)) === null
      || !workload || typeof workload !== "object" || Array.isArray(workload)
      || Object.keys(workload).some(key => !Object.hasOwn(OPTIONS, key))) return null;
  const clean = {} as AiWorkload;
  for (const key of Object.keys(OPTIONS) as (keyof AiWorkload)[]) {
    if (!validAiQuantity(key, workload[key])) return null;
    clean[key] = workload[key];
  }
  if (clean.inputTokens < MIN_CACHE_TOKENS && clean.cachedPct) return null;
  return { presetId, modelId, embeddingId, region, currency, discountPct, workload: clean };
}

export { amount };
export function quoteAmounts(cost: AiCost) {
  if (!cost.priced) throw new Error("Cannot save a quote with missing token rates.");
  return {
    ...tokenTotals(cost),
    saved: amount(cost.saved),
    // Include the retail amount in the reviewed totals even when a full discount makes net zero.
    ...(cost.discountPct > 0 ? { retailMonthly: amount(cost.retailMonthly), discountAmount: amount(cost.discountAmount) } : {}),
  };
}
