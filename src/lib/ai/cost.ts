/**
 * AI cost engine: what a generative AI workload costs a month on Azure OpenAI (Foundry Models),
 * from the tokens each request uses and how many requests there are.
 *
 * Token prices are Microsoft's retail list prices for Global Standard deployments, looked up live.
 * Practices built in, following Microsoft's guidance on managing Azure OpenAI costs:
 * - input, cached input and output tokens are priced apart (output usually costs 4–8 times input);
 * - prompt caching: repeated prompt prefixes bill at the cached rate;
 * - the Batch API, for work that can wait up to 24 hours, bills at half the standard rate;
 * - the same workload is priced on every model, so a smaller model or routing can be weighed.
 */

export type AiModel = {
  id: string;
  label: string;
  /** Exact retail meter names: input, cached input (if offered) and output. */
  meters: { input: string; cached?: string; output?: string };
  note: string;
  kind: "chat" | "embedding";
};

export const AI_MODELS: AiModel[] = [
  { id: "gpt-5.2", label: "GPT-5.2", kind: "chat", note: "Complex reasoning and agent workflows.", meters: { input: "GPT 5.2 inp Gl 1M Tokens", cached: "GPT 5.2 cd inp Gl 1M Tokens", output: "GPT 5.2 opt Gl 1M Tokens" } },
  { id: "gpt-5.1", label: "GPT-5.1", kind: "chat", note: "Flagship reasoning model.", meters: { input: "GPT 5.1 inp Gl 1M Tokens", cached: "GPT 5.1 cd inp Gl 1M Tokens", output: "GPT 5.1 opt Gl 1M Tokens" } },
  { id: "gpt-5", label: "GPT-5", kind: "chat", note: "Reasoning model for complex tasks.", meters: { input: "GPT 5 Inpt Glbl 1M Tokens", cached: "GPT 5 cchd Inpt Glbl 1M Tokens", output: "GPT 5 outpt Glbl 1M Tokens" } },
  { id: "gpt-5-mini", label: "GPT-5 mini", kind: "chat", note: "Most everyday chat, extraction and RAG at a fraction of the cost.", meters: { input: "GPT 5 Mini Inpt Glbl 1M Tokens", cached: "GPT 5 Mini cchd Inpt Glbl 1M Tokens", output: "GPT 5 Mini outpt Glbl 1M Tokens" } },
  { id: "gpt-5-nano", label: "GPT-5 nano", kind: "chat", note: "Classification, routing and short answers at the lowest cost.", meters: { input: "GPT 5 Nano Inpt Glbl 1M Tokens", cached: "GPT 5 Nano cchd Inpt Glbl 1M Tokens", output: "GPT 5 Nano outpt Glbl 1M Tokens" } },
  { id: "gpt-4.1", label: "GPT-4.1", kind: "chat", note: "Long context (up to 1M tokens), no reasoning step.", meters: { input: "gpt 4.1 Inp glbl Tokens", cached: "gpt 4.1 cached Inp glbl Tokens", output: "gpt 4.1 Outp glbl Tokens" } },
  { id: "gpt-4.1-mini", label: "GPT-4.1 mini", kind: "chat", note: "Fast, low-cost long-context model.", meters: { input: "gpt 4.1 mini Inp glbl Tokens", cached: "gpt 4.1 mini cached Inp glbl Tokens", output: "gpt 4.1 mini Outp glbl Tokens" } },
  { id: "gpt-4o", label: "GPT-4o", kind: "chat", note: "Earlier multimodal model; consider GPT-5 mini or GPT-4.1 for new work.", meters: { input: "gpt 4o 1120 Inp glbl Tokens", cached: "gpt 4o 1120 cached Inp glbl Tokens", output: "gpt 4o 1120 Outp glbl Tokens" } },
  { id: "o4-mini", label: "o4-mini", kind: "chat", note: "Small reasoning model for maths, code and logic.", meters: { input: "o4-mini 0416 Inp glbl Tokens", cached: "o4-mini 0416 cached Inp glbl Tokens", output: "o4-mini 0416 Outp glbl Tokens" } },
  { id: "embed-3-large", label: "text-embedding-3-large", kind: "embedding", note: "Highest-quality embeddings for search and RAG.", meters: { input: "text-embedding-3-large-glbl Tokens" } },
  { id: "embed-3-small", label: "text-embedding-3-small", kind: "embedding", note: "Low-cost embeddings; often good enough for RAG.", meters: { input: "text-embedding-3-small-glbl Tokens" } },
];

/** Price per million tokens, by meter name. */
export type TokenRates = Record<string, number>;

/** Turns a retail price into a price per million tokens, whatever unit the meter uses. */
export function perMillion(price: number, unitOfMeasure: string): number {
  const unit = unitOfMeasure.trim().toUpperCase();
  if (unit === "1M") return price;
  if (unit === "1K") return price * 1000;
  const number = Number(unit.replace(/[^0-9.]/g, ""));
  return number > 0 ? (price / number) * 1_000_000 : price;
}

export type AiWorkload = {
  /** Requests a day. */
  requestsPerDay: number;
  /** Days a month with that traffic. */
  daysPerMonth: number;
  /** Tokens sent per request: system prompt, history, retrieved text and the question. */
  inputTokens: number;
  /** Tokens returned per request, including reasoning tokens for reasoning models. */
  outputTokens: number;
  /** Share of input tokens served from the prompt cache, percent. */
  cachedPct: number;
  /** Share of requests sent through the Batch API at half price, percent. */
  batchPct: number;
  /** Embedding tokens per request (for example, embedding the question in RAG); 0 for none. */
  embeddingTokens: number;
};

export const WORKLOAD_PRESETS: { id: string; label: string; note: string; workload: Omit<AiWorkload, "requestsPerDay" | "daysPerMonth"> }[] = [
  { id: "chat", label: "Chat assistant", note: "Conversation with some history; short answers.", workload: { inputTokens: 1500, outputTokens: 400, cachedPct: 30, batchPct: 0, embeddingTokens: 0 } },
  { id: "rag", label: "Search over documents (RAG)", note: "Question plus retrieved passages; the question is embedded for search.", workload: { inputTokens: 4000, outputTokens: 500, cachedPct: 20, batchPct: 0, embeddingTokens: 50 } },
  { id: "summarise", label: "Summarising documents", note: "Long documents in, short summaries out; can often run in batch.", workload: { inputTokens: 8000, outputTokens: 600, cachedPct: 10, batchPct: 50, embeddingTokens: 0 } },
  { id: "agent", label: "Agent or automation", note: "Several model calls per task with tools; large prompts that repeat.", workload: { inputTokens: 12000, outputTokens: 1500, cachedPct: 50, batchPct: 0, embeddingTokens: 0 } },
  { id: "classify", label: "Classifying or extracting", note: "Short inputs and very short outputs, often at high volume.", workload: { inputTokens: 600, outputTokens: 60, cachedPct: 40, batchPct: 30, embeddingTokens: 0 } },
];

type Charges = {
  input: number;
  cached: number;
  output: number;
  embedding: number;
  /** Retail subtotal after caching and Batch, before any agreement discount. */
  retailMonthly: number;
  discountAmount: number;
  discountPct: number;
  monthly: number;
  perThousandRequests: number;
  /** What the Batch and caching choices save a month against sending everything at the standard rate. */
  saved: number;
};
export type AiCost = { modelId: string; monthlyRequests: number } & (
  | ({ priced: true; missing: [] } & Charges)
  | ({ priced: false; missing: string[] } & { [K in keyof Charges]: null })
);

export const BATCH_DISCOUNT = 0.5;

/** Blank is list price. Reject malformed values instead of silently changing an estimate. */
export function parseAiDiscount(value: string): number | null {
  if (value === "") return 0;
  return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) && Number(value) <= 100 ? Number(value) : null;
}

/** Monthly cost of a workload on one model. Embeddings, if any, are priced on the chosen embedding model. */
export function aiCost(model: AiModel, workload: AiWorkload, rates: TokenRates, embeddingModel?: AiModel, discountPct = 0): AiCost {
  if (!Number.isFinite(discountPct) || parseAiDiscount(String(discountPct)) === null) throw new RangeError("Invalid agreement discount.");
  const requests = Math.max(0, workload.requestsPerDay) * Math.max(0, workload.daysPerMonth);
  const millions = (tokens: number) => (tokens * requests) / 1_000_000;
  const inputRate = rates[model.meters.input];
  const outputRate = model.meters.output ? rates[model.meters.output] : undefined;
  const cachedRate = model.meters.cached ? rates[model.meters.cached] : undefined;
  const embeddingRate = embeddingModel ? rates[embeddingModel.meters.input] : undefined;
  const valid = (price?: number) => price != null && Number.isFinite(price) && price >= 0;
  const missing: string[] = [];
  if (!valid(inputRate)) missing.push(model.label + " input");
  if (model.kind === "chat") {
    if (workload.cachedPct > 0 && !valid(cachedRate)) missing.push(model.label + " cached input");
    if (!valid(outputRate)) missing.push(model.label + " output");
    if (workload.embeddingTokens > 0 && !valid(embeddingRate)) missing.push((embeddingModel?.label ?? "Selected model") + " embeddings");
  }
  if (missing.length) return {
    modelId: model.id, priced: false, missing, monthlyRequests: requests,
    input: null, cached: null, output: null, embedding: null,
    retailMonthly: null, discountAmount: null, discountPct: null, monthly: null, perThousandRequests: null, saved: null,
  };
  const cachedShare = model.kind === "embedding" ? 0 : Math.min(100, Math.max(0, workload.cachedPct)) / 100;
  const batchFactor = 1 - (Math.min(100, Math.max(0, workload.batchPct)) / 100) * BATCH_DISCOUNT;
  const inputTokens = workload.inputTokens;
  const input = millions(inputTokens * (1 - cachedShare)) * (inputRate ?? 0) * batchFactor;
  const cached = cachedShare ? millions(inputTokens * cachedShare) * (cachedRate ?? 0) * batchFactor : 0;
  const output = model.kind === "embedding" ? 0 : millions(workload.outputTokens) * (outputRate ?? 0) * batchFactor;
  const embedding = model.kind === "chat" && workload.embeddingTokens > 0 ? millions(workload.embeddingTokens) * (embeddingRate ?? 0) : 0;
  const retailMonthly = input + cached + output + embedding;
  const factor = (100 - discountPct) / 100;
  const monthly = retailMonthly * factor;
  const standard = millions(inputTokens) * (inputRate ?? 0) + (model.kind === "embedding" ? 0 : millions(workload.outputTokens) * (outputRate ?? 0)) + embedding;
  return {
    modelId: model.id,
    priced: true,
    missing: [],
    monthlyRequests: requests,
    input: input * factor,
    cached: cached * factor,
    output: output * factor,
    embedding: embedding * factor,
    retailMonthly,
    discountAmount: retailMonthly - monthly,
    discountPct,
    monthly,
    perThousandRequests: requests > 0 ? (monthly / requests) * 1000 : 0,
    saved: Math.max(0, standard - retailMonthly),
  };
}

/** Every meter name the engine needs, for one price lookup. */
export function aiMeterNames(): string[] {
  return [...new Set(AI_MODELS.flatMap((model) => [model.meters.input, model.meters.cached, model.meters.output].filter((name): name is string => !!name)))];
}
