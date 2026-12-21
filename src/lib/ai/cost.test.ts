import { describe, expect, it } from "vitest";
import { AI_MODELS, aiCost, aiMeterNames, parseAiDiscount, perMillion, WORKLOAD_PRESETS } from "./cost";
import { createDisplayFormat } from "../display-format";
import { OPTIONS, quoteAmounts } from "./quote-input";

const model = AI_MODELS.find((item) => item.id === "gpt-5-mini")!;
const embed = AI_MODELS.find((item) => item.id === "embed-3-small")!;
const rates = {
  [model.meters.input]: 0.25, [model.meters.cached!]: 0.025, [model.meters.output!]: 2, [embed.meters.input]: 0.02,
  [model.batch!.input]: 0.125, [model.batch!.cached!]: 0.0125, [model.batch!.output]: 1,
};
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

  it("matches saved Canadian token charges on half-cent monthly and annual boundaries", () => {
    const { money } = createDisplayFormat();
    const chat = AI_MODELS.find(item => item.id === "gpt-4o")!;
    const batched = aiCost(chat, {
      ...base, requestsPerDay: 5000, inputTokens: 1500, outputTokens: 400, cachedPct: 30, batchPct: 100,
    }, {
      [chat.meters.input]: 3.579, [chat.meters.output!]: 14.315,
      [chat.batch!.input]: 1.789, [chat.batch!.output]: 7.157,
    });
    // 225M Batch input at CAD 1.789, including the repeated prefix, and 60M output at CAD 7.157.
    expect(batched.monthly).toBe(831.945);
    expect(money(batched.monthly, "CAD")).toBe("CAD 831.95");
    expect(money(quoteAmounts(batched).monthly, "CAD")).toBe(money(batched.monthly, "CAD"));
    expect(batched.annual).toBe(9983.34);

    const classifier = AI_MODELS.find(item => item.id === "gpt-5.1")!;
    const standard = aiCost(classifier, {
      ...base, requestsPerDay: 5000, inputTokens: 600, outputTokens: 60,
    }, { [classifier.meters.input]: 1.789375, [classifier.meters.output!]: 14.315 });
    // Keep every fraction of the monthly CAD 289.87875 until the annual total is computed.
    expect(standard.monthly).toBe(289.87875);
    expect(standard.annual).toBe(3478.545);
    expect(money(standard.annual, "CAD")).toBe("CAD 3,478.55");
    expect(money(quoteAmounts(standard).annual, "CAD")).toBe(money(standard.annual, "CAD"));
  });

  it("uses cached and Batch meter prices", () => {
    const cached = aiCost(model, { ...base, inputTokens: 2000, cachedPct: 50 }, rates);
    expect(cached.input).toBeCloseTo(75, 6);
    expect(cached.cached).toBeCloseTo(7.5, 6);
    const batch = aiCost(model, { ...base, batchPct: 100 }, rates);
    expect(batch.monthly).toBeCloseTo(97.5, 6);
    expect(batch.saved).toBeCloseTo(97.5, 6);
  });

  it("prevents impossible cache savings on short prompts", () => {
    const noCache = { ...rates };
    delete noCache[model.meters.cached!];
    expect(aiCost(model, { ...base, cachedPct: 50 }, noCache)).toMatchObject({ cached: 0, monthly: 195 });
    expect(aiCost(model, { ...base, inputTokens: 1024, cachedPct: 50 }, rates).cached).toBeCloseTo(3.84, 8);
    expect(WORKLOAD_PRESETS.find(p => p.id === "classify")!.workload.cachedPct).toBe(0);
  });

  it("uses observed Batch prices even if they differ from half the regular price", () => {
    const custom = { ...rates, [model.batch!.input]: 0.16, [model.batch!.cached!]: 0.01, [model.batch!.output]: 0.7 };
    const workload = { ...base, inputTokens: 2000, cachedPct: 50, batchPct: 25, embeddingTokens: 50 };
    const cost = aiCost(model, workload, custom, embed);
    expect(cost.input).toBeCloseTo(300 * (0.25 * 0.75 + 0.16 * 0.25));
    expect(cost.cached).toBeCloseTo(300 * (0.025 * 0.75 + 0.01 * 0.25));
    expect(cost.output).toBeCloseTo(60 * (2 * 0.75 + 0.7 * 0.25));
    expect(cost.embedding).toBeCloseTo(0.3);
    for (const meter of Object.values(model.batch!)) {
      const partial = { ...custom };
      delete partial[meter];
      expect(aiCost(model, workload, partial, embed).monthly).toBeNull();
      expect(aiCost(model, { ...workload, batchPct: 0 }, partial, embed).priced).toBe(true);
    }
  });

  it("avoids a double discount when there is no distinct cached Batch SKU", () => {
    const gpt41 = AI_MODELS.find(item => item.id === "gpt-4.1")!;
    const prices = { [gpt41.meters.input]: 2, [gpt41.meters.cached!]: 0.5, [gpt41.meters.output!]: 8,
      [gpt41.batch!.input]: 1, [gpt41.batch!.output]: 4 };
    const cost = aiCost(gpt41, { ...base, inputTokens: 2000, cachedPct: 50, batchPct: 100 }, prices);
    expect(cost).toMatchObject({ input: 300, cached: 300, output: 240, monthly: 840 });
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

describe("negotiated token pricing", () => {
  it("separates the agreement discount from cache and Batch savings and discounts all components once", () => {
    const workload = { ...base, inputTokens: 2000, cachedPct: 30, batchPct: 50, embeddingTokens: 50 };
    const retail = aiCost(model, workload, rates, embed);
    const cost = aiCost(model, workload, rates, embed, 12.25);
    if (!cost.priced || !retail.priced) throw Error("Expected complete prices");
    expect(cost.saved).toBe(retail.saved);
    expect(cost.retailMonthly).toBe(retail.monthly);
    expect(cost.discountAmount).toBeCloseTo(retail.monthly * 0.1225, 9);
    for (const key of ["input", "cached", "output", "embedding", "monthly", "perThousandRequests"] as const) {
      expect(cost[key]).toBeCloseTo(retail[key] * 0.8775, 9);
    }
    expect(cost.input + cost.cached + cost.output + cost.embedding).toBeCloseTo(cost.monthly, 9);
  });

  it("still requires complete prices when a 100% discount makes the quote free", () => {
    expect(aiCost(model, base, {}, embed, 100).priced).toBe(false);
    const eligible = aiCost(model, base, rates, embed, 100);
    expect(eligible).toMatchObject({ monthly: 0, retailMonthly: 195, discountAmount: 195 });
    expect(quoteAmounts(eligible).retailMonthly).toBe("195.0000000000");
  });

  it("handles a blank or decimal input and rejects out-of-range or malformed percentages", () => {
    expect(parseAiDiscount("")).toBe(0);
    expect(parseAiDiscount(".25")).toBe(0.25);
    expect(parseAiDiscount("35.00")).toBe(35);
    for (const value of ["-0.1", "100.01", "12.345", "1e1", "NaN", "35%", " "]) {
      expect(parseAiDiscount(value)).toBeNull();
    }
  });
});
