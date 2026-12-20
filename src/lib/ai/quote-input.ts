import { REGIONS } from "../azure/regions";
import { AI_MODELS, WORKLOAD_PRESETS, type AiCost, type AiWorkload } from "./cost";

export type AiQuoteInput = {
  presetId: string;
  modelId: string;
  embeddingId: string;
  region: string;
  workload: AiWorkload;
};

export const OPTIONS = {
  requestsPerDay: [100, 500, 1000, 5000, 10000, 50000, 100000, 500000, 1000000],
  daysPerMonth: [22, 30],
  inputTokens: [250, 500, 600, 1000, 1500, 2000, 4000, 8000, 12000, 16000, 32000, 64000],
  outputTokens: [60, 100, 250, 400, 500, 600, 1000, 1500, 2000, 4000],
  cachedPct: [0, 10, 20, 30, 40, 50, 70],
  batchPct: [0, 25, 30, 50, 75, 100],
  embeddingTokens: [0, 50],
};

/** Whitelist inputs from both the browser and the original settings of a saved quote. */
export function quoteInput(raw: unknown): AiQuoteInput | null {
  if (!raw || typeof raw !== "object") return null;
  const { presetId, modelId, embeddingId, region, workload } = raw as AiQuoteInput;
  const preset = WORKLOAD_PRESETS.find(item => item.id === presetId);
  if (!preset || !AI_MODELS.some(item => item.kind === "chat" && item.id === modelId)
      || !AI_MODELS.some(item => item.kind === "embedding" && item.id === embeddingId)
      || !REGIONS.some(item => item.featured && item.id === region)
      || !workload || workload.embeddingTokens !== preset.workload.embeddingTokens) return null;
  const clean = {} as AiWorkload;
  for (const key of Object.keys(OPTIONS) as (keyof AiWorkload)[]) {
    if (!OPTIONS[key].includes(workload[key])) return null;
    clean[key] = workload[key];
  }
  return { presetId, modelId, embeddingId, region, workload: clean };
}

// Keep sub-cent token costs. Round only for display.
export const amount = (n: number) => n.toFixed(10);
export function quoteAmounts(cost: AiCost) {
  if (!cost.priced) throw new Error("Cannot save a quote with missing token rates.");
  return {
    input: amount(cost.input), cached: amount(cost.cached), output: amount(cost.output),
    embedding: amount(cost.embedding), monthly: amount(cost.monthly), annual: amount(cost.monthly * 12),
    saved: amount(cost.saved),
  };
}
