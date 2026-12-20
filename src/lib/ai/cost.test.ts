import { describe, expect, it } from "vitest";
import { AI_MODELS, aiCost, aiMeterNames, perMillion, WORKLOAD_PRESETS } from "./cost";

const model = AI_MODELS.find((item) => item.id === "gpt-5-mini")!;
const embed = AI_MODELS.find((item) => item.id === "embed-3-small")!;
const rates = { [model.meters.input]: 0.25, [model.meters.cached!]: 0.025, [model.meters.output!]: 2, [embed.meters.input]: 0.02 };
const base = { requestsPerDay: 10000, daysPerMonth: 30, inputTokens: 1000, outputTokens: 200, cachedPct: 0, batchPct: 0, embeddingTokens: 0 };

describe("aiCost", () => {
  it("prices input and output tokens per million", () => {
    const cost = aiCost(model, base, rates);
    // 300,000 requests: 300M input at 0.25 and 60M output at 2.
    expect(cost.monthlyRequests).toBe(300000);
    expect(cost.input).toBeCloseTo(75, 6);
    expect(cost.output).toBeCloseTo(120, 6);
    expect(cost.monthly).toBeCloseTo(195, 6);
    expect(cost.perThousandRequests).toBeCloseTo(0.65, 6);
    expect(cost.saved).toBe(0);
  });

  it("bills cached input at the cached rate and batch at half price", () => {
    const cached = aiCost(model, { ...base, cachedPct: 50 }, rates);
    expect(cached.input).toBeCloseTo(37.5, 6);
    expect(cached.cached).toBeCloseTo(3.75, 6);
    const batch = aiCost(model, { ...base, batchPct: 100 }, rates);
    expect(batch.monthly).toBeCloseTo(97.5, 6);
    expect(batch.saved).toBeCloseTo(97.5, 6);
  });

  it("adds embeddings on the chosen embedding model", () => {
    const cost = aiCost(model, { ...base, embeddingTokens: 50 }, rates, embed);
    expect(cost.embedding).toBeCloseTo(0.3, 6);
  });

  it("marks a model unpriced when its meters are missing", () => {
    expect(aiCost(AI_MODELS[0], base, rates).priced).toBe(false);
  });

  it("converts units to a price per million tokens", () => {
    expect(perMillion(0.002, "1K")).toBeCloseTo(2, 9);
    expect(perMillion(1.75, "1M")).toBe(1.75);
    expect(aiMeterNames().length).toBeGreaterThan(20);
    expect(WORKLOAD_PRESETS.length).toBe(5);
  });
});
