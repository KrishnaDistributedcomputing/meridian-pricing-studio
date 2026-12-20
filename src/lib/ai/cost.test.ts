import { describe, expect, it } from "vitest";
import { AI_MODELS, aiCost, aiMeterNames, perMillion, WORKLOAD_PRESETS } from "./cost";
import { OPTIONS, quoteAmounts } from "./quote-input";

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

  it.each([
    [model.meters.input, "GPT-5 mini input"],
    [model.meters.cached!, "GPT-5 mini cached input"],
    [model.meters.output!, "GPT-5 mini output"],
    [embed.meters.input, "text-embedding-3-small embeddings"],
  ])("withholds incomplete RAG totals and identifies a missing %s meter", (meter, description) => {
    const rag = { ...base, requestsPerDay: 5000, ...WORKLOAD_PRESETS.find(p => p.id === "rag")!.workload };
    expect(aiCost(model, rag, rates, embed).monthly).toBeCloseTo(273.15);
    const partial = { ...rates };
    delete partial[meter];
    const cost = aiCost(model, rag, partial, embed);
    expect(cost).toMatchObject({ priced: false, missing: [description], monthly: null, perThousandRequests: null, saved: null });
    expect(() => quoteAmounts(cost)).toThrow("missing token rates");
  });

  it("allows free meters and requires only the optional rates in use", () => {
    const free = { [model.meters.input]: 0, [model.meters.output!]: 0 };
    expect(aiCost(model, base, free, embed)).toMatchObject({ priced: true, monthly: 0, saved: 0 });
    expect(aiCost(model, base, { ...free, [embed.meters.input]: NaN, [model.meters.cached!]: NaN }, embed))
      .toMatchObject({ priced: true, monthly: 0, saved: 0 });
    expect(aiCost(model, { ...base, embeddingTokens: 50 }, { ...free, [embed.meters.input]: 0 }, embed))
      .toMatchObject({ priced: true, monthly: 0, embedding: 0 });
    expect(aiCost(model, { ...base, embeddingTokens: 50 }, free).priced).toBe(false);
    for (const bad of [NaN, Infinity, -1]) {
      expect(aiCost(model, base, { ...rates, [model.meters.input]: bad }).priced).toBe(false);
    }
  });

  it("offers the exact values of each preset when switching workloads", () => {
    let workload = { ...base };
    for (const preset of [...WORKLOAD_PRESETS, WORKLOAD_PRESETS[0]]) {
      workload = { ...workload, ...preset.workload };
      const displayed = Object.fromEntries(Object.entries(workload).map(([key, value]) =>
        [key, OPTIONS[key as keyof typeof OPTIONS].find(option => option === value)]));
      expect(displayed).toEqual({ ...base, ...preset.workload });
    }
  });

  it("converts units to a price per million tokens", () => {
    expect(perMillion(0.002, "1K")).toBeCloseTo(2, 9);
    expect(perMillion(1.75, "1M")).toBe(1.75);
    expect(aiMeterNames().length).toBeGreaterThan(20);
    expect(WORKLOAD_PRESETS.length).toBe(5);
  });
});
