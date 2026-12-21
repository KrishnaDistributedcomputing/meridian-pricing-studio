"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AI_MODELS, aiCost, batchBasis, deployment, MIN_CACHE_TOKENS, parseAiDiscount, WORKLOAD_PRESETS, type AiWorkload, type TokenRates } from "@/lib/ai/cost";
import { regionsByGeography } from "@/lib/azure/regions";
import { currencyForRegion } from "@/lib/azure/region-currency";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";
import { useDisplayFormat } from "@/lib/display-client";
import { LEARN } from "@/lib/learn-links";
import { Field } from "./ui";
import { OPTIONS } from "@/lib/ai/quote-input";
import { AiSaveQuote, resumeAiQuote } from "./ai-save-quote";

const { requestsPerDay: REQUESTS, inputTokens: PROMPT, outputTokens: ANSWER, cachedPct: CACHED, batchPct: BATCH } = OPTIONS;
const REGION_GROUPS = regionsByGeography().filter(group => group.geography !== "Global");
const CHAT_MODELS = AI_MODELS.filter((model) => model.kind === "chat");
const EMBED_MODELS = AI_MODELS.filter((model) => model.kind === "embedding");

const PRACTICES: { title: string; body: string; link?: (typeof LEARN)[keyof typeof LEARN] }[] = [
  { title: "Pick the smallest model that does the job", body: "Mini and nano models cost a tenth or less of the flagship. Test quality on your own prompts, and route only the hard requests to a large model.", link: LEARN.aiCosts },
  { title: "Keep prompts short and answers capped", body: "Input is paid on every call: trim system prompts, history and retrieved passages. Set max output tokens; output usually costs 4 to 8 times input." },
  { title: "Put the fixed part of the prompt first", body: "Prompt caching bills a repeated prefix at the cached rate, often a tenth of input. Keep instructions and tools at the start and the changing text at the end.", link: LEARN.aiCaching },
  { title: "Batch anything that can wait", body: "The Batch API targets a 24-hour turnaround for tasks like document processing or nightly evaluations. Compare the published prices for your model and region.", link: LEARN.aiBatch },
  { title: "Cap what each app can use", body: "Give each app its own deployment with a tokens-per-minute quota, so a runaway loop cannot run up the bill.", link: LEARN.aiQuota },
  { title: "Watch tokens, not only money", body: "Track input, cached and output tokens per deployment in Azure Monitor, and tag deployments by app and team so the cost can be shown back.", link: LEARN.aiMonitor },
  { title: "Reserve capacity only for steady volume", body: "Provisioned throughput (PTU) suits high, predictable traffic that needs steady latency. Below that, pay per token. Price PTU in the Azure calculator.", link: LEARN.aiProvisioned },
];

/** What an AI workload costs a month on Azure OpenAI, by model, from live list prices. */
export function AiCosts() {
  const { money, rate, date, settings } = useDisplayFormat();
  const number = (value: number) => value.toLocaleString(settings.locale);
  const [presetId, setPresetId] = useState(WORKLOAD_PRESETS[0].id);
  const [modelId, setModelId] = useState("gpt-5-mini");
  const [embeddingId, setEmbeddingId] = useState("embed-3-small");
  const [region, setRegion] = useState("eastus");
  const [currency, setCurrency] = useState<CurrencyCode>(() => currencyForRegion(region));
  const [discount, setDiscount] = useState("");
  const discountPct = parseAiDiscount(discount);
  const [workload, setWorkload] = useState<AiWorkload>({ requestsPerDay: 5000, daysPerMonth: 30, ...WORKLOAD_PRESETS[0].workload });
  const [prices, setPrices] = useState<{ region: string; currency: CurrencyCode; rates: TokenRates } | null>(null);
  const rates = prices?.region === region && prices.currency === currency ? prices.rates : null;
  const [quoteName, setQuoteName] = useState<string | null>(null);
  useEffect(() => {
    const draft = resumeAiQuote();
    if (!draft) return;
    setPresetId(draft.input.presetId);
    setModelId(draft.input.modelId);
    setEmbeddingId(draft.input.embeddingId);
    setRegion(draft.input.region);
    setCurrency(draft.input.currency ?? "USD");
    setDiscount(draft.input.discountPct ? String(draft.input.discountPct) : "");
    setWorkload(draft.input.workload);
    setQuoteName(draft.name);
  }, []);

  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setPrices(null);
    setError("");
    fetch(`/api/ai/prices?region=${region}&currency=${currency}&batch=1`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Prices could not be loaded.");
        if (body.region !== region || body.currency !== currency || !body.rates || body.source === "stale") {
          throw new Error("Current token prices are unavailable for this region. Select another region or try again later.");
        }
        if (!controller.signal.aborted) {
          setPrices({ region, currency, rates: body.rates });
          setFetchedAt(body.fetchedAt ?? null);
        }
      })
      .catch((reason: unknown) => !controller.signal.aborted && setError(reason instanceof Error ? reason.message : "Prices could not be loaded."));
    return () => controller.abort();
  }, [region, currency]);

  const set = (patch: Partial<AiWorkload>) => setWorkload((current) => ({ ...current, ...patch }));
  const pickPreset = (id: string) => {
    const preset = WORKLOAD_PRESETS.find((item) => item.id === id)!;
    setPresetId(id);
    setWorkload((current) => ({ ...current, ...preset.workload }));
  };
  const model = AI_MODELS.find((item) => item.id === modelId)!;
  const embeddingModel = AI_MODELS.find((item) => item.id === embeddingId)!;
  const cost = rates && discountPct !== null ? aiCost(model, workload, rates, embeddingModel, discountPct) : null;
  const comparison = useMemo(() => {
    if (!rates || discountPct === null) return [];
    return CHAT_MODELS.flatMap((item) => {
      const result = aiCost(item, workload, rates, embeddingModel, discountPct);
      return result.priced ? [{ model: item, cost: result }] : [];
    })
      .sort((a, b) => a.cost.monthly - b.cost.monthly);
  }, [rates, workload, embeddingModel, discountPct]);
  const cheapest = comparison[0]?.cost.monthly ?? 0;
  const preset = WORKLOAD_PRESETS.find((item) => item.id === presetId)!;
  const shortPrompt = workload.inputTokens < MIN_CACHE_TOKENS;
  const select = (value: number, options: number[], format: (value: number) => string, onPick: (value: number) => void, disabled = false) => (
    <select className="text-input" disabled={disabled} value={value} onChange={(event) => onPick(Number(event.target.value))}>
      {options.map((option) => <option key={option} value={option}>{format(option)}</option>)}
    </select>
  );

  return (
    <div className="page ai-costs">
      <header className="page-head">
        <div>
          <div className="kicker">AI cost management</div>
          <h1>AI costs</h1>
          <p>Compare Azure OpenAI models in Microsoft Foundry. Estimate token charges using regional retail prices, prompt caching, Batch usage and your negotiated discount.</p>
        </div>
        <button className="btn primary" type="button" disabled={!cost?.priced}
          onClick={() => setQuoteName(preset.label + " · " + model.label)}>Save quote</button>
      </header>
      {quoteName !== null && discountPct !== null && cost?.priced && <AiSaveQuote
        input={{ presetId, modelId, embeddingId, region, currency, discountPct, workload }} cost={cost} initialName={quoteName}
        close={() => setQuoteName(null)}
        updateRates={next => setPrices({ region, currency, rates: { ...rates, ...next } })}
      />}

      <section className="card pad ai-form" aria-labelledby="ai-form-title">
        <h2 id="ai-form-title" className="sr-only">Describe the workload</h2>
        <div className="ai-fields">
          <Field label="What it does" hint={preset.note}>
            <select className="text-input" value={presetId} onChange={(event) => pickPreset(event.target.value)}>
              {WORKLOAD_PRESETS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </Field>
          <Field label="Model" hint={model.note}>
            <select className="text-input" value={modelId} onChange={(event) => setModelId(event.target.value)}>
              {CHAT_MODELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </Field>
          <Field label="Requests a day">{select(workload.requestsPerDay, REQUESTS, number, (requestsPerDay) => set({ requestsPerDay }))}</Field>
          <Field label="Days a month">
            <select className="text-input" value={workload.daysPerMonth} onChange={(event) => set({ daysPerMonth: Number(event.target.value) })}>
              <option value={30}>Every day (30)</option>
              <option value={22}>Working days (22)</option>
            </select>
          </Field>
          <Field label="Prompt size" hint="Tokens sent with each request: instructions, history, retrieved text and the question. About 750 words is 1,000 tokens.">
            {select(workload.inputTokens, PROMPT, (value) => `${number(value)} tokens`, (inputTokens) => set({ inputTokens, ...(inputTokens < MIN_CACHE_TOKENS ? { cachedPct: 0 } : {}) }))}
          </Field>
          <Field label="Answer size" hint="Tokens returned per request. Reasoning models also bill their hidden reasoning tokens as output, so allow more.">
            {select(workload.outputTokens, ANSWER, (value) => `${number(value)} tokens`, (outputTokens) => set({ outputTokens }))}
          </Field>
          <Field label="Prompt served from cache" hint="Use the average share of input tokens served from cache across requests. A cache hit requires an identical prefix of at least 1,024 tokens.">
            {select(workload.cachedPct, CACHED, (value) => (value ? `${value}%` : "None"), (cachedPct) => set({ cachedPct }), shortPrompt)}
          </Field>
          <Field label="Sent through Batch" hint="Share of requests sent asynchronously. This estimate uses published Global Batch rates for the selected region.">
            {select(workload.batchPct, BATCH, (value) => (value ? `${value}%` : "None"), (batchPct) => set({ batchPct }))}
          </Field>
          {workload.embeddingTokens > 0 ? (
            <Field label="Embedding model" hint={number(workload.embeddingTokens) + " embedding tokens per request for search."}>
              <select className="text-input" value={embeddingId} onChange={(event) => setEmbeddingId(event.target.value)}>
                {EMBED_MODELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </Field>
          ) : null}
        </div>
        {shortPrompt && <p className="muted small">Caching is off for prompts under 1,024 tokens.</p>}
        {workload.batchPct > 0 && <p className="muted small">{batchBasis(model, workload)}</p>}
        <div className="ai-fields ai-pricing">
          <Field label="Region" hint="Choose a region to load Foundry token prices. Meter availability varies by model and region.">
            <select className="text-input" value={region} onChange={(event) => {
              const next = event.target.value;
              setRegion(next);
              setCurrency(currencyForRegion(next));
            }}>
              {REGION_GROUPS.map(group => (
                <optgroup key={group.geography} label={group.geography}>
                  {group.regions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>
              ))}
            </select>
          </Field>
          <Field label="Currency" hint="The region selects a currency automatically. You can override it until you select another region.">
            <select className="text-input" value={currency} onChange={event => setCurrency(event.target.value as CurrencyCode)}>
              {CURRENCIES.map(code => <option key={code}>{code}</option>)}
            </select>
          </Field>
          <Field label="MACC discount (%) · optional">
            <input className="text-input" type="text" inputMode="decimal" autoComplete="off" placeholder="0"
              aria-invalid={discountPct === null} aria-describedby="ai-discount-note" value={discount}
              onChange={event => setDiscount(event.target.value)} />
          </Field>
          {discountPct === null ? (
            <p id="ai-discount-note" className="small" role="alert">Enter 0 to 100% with up to two decimal places, or leave blank.</p>
          ) : discountPct > 0 && cost?.priced ? (
            <div id="ai-discount-note" className="small" role="status">
              <span className="muted">Before discount {money(cost.retailMonthly, currency)}</span>
              <strong>You save {money(cost.discountAmount, currency)}/month</strong>
            </div>
          ) : (
            <p id="ai-discount-note" className="muted small">Enter a negotiated rate only if it applies to all token charges. Leave blank for retail prices.</p>
          )}
        </div>
      </section>

      {error ? <p className="warn">{error}</p> : null}
      {!rates && !error ? <p className="muted">Loading Microsoft&apos;s token prices…</p> : null}

      {cost ? (
        <>
          {!cost.priced ? <p className="warn" role="alert">Missing {currency} rates for {cost.missing.join(", ")}. {cost.missing.some(rate => rate.includes("Batch")) ? "Set Sent through Batch to None or choose another model or region." : "Choose another model, currency or region to see a complete estimate."}</p> : <>
          <dl className="roi-kpis ai-kpis">
            <div><dt>A month</dt><dd>{money(cost.monthly, currency)}</dd></div>
            <div><dt>A year</dt><dd>{money(cost.monthly * 12, currency)}</dd></div>
            <div><dt>Per 1,000 requests</dt><dd>{rate(cost.perThousandRequests, currency, 2)}</dd></div>
            <div><dt>Requests a month</dt><dd>{number(cost.monthlyRequests)}</dd></div>
            <div><dt>Saved by caching and Batch</dt><dd className="roi-pos">{money(cost.saved, currency)}</dd></div>
          </dl>
          <section className="card pad" aria-labelledby="ai-breakdown-title">
            <h3 id="ai-breakdown-title">Where the money goes on {model.label}</h3>
            <div className="ai-bars">
              {([
                ["Input tokens", cost.input],
                ["Cached input", cost.cached],
                ["Output tokens", cost.output],
                ...(workload.embeddingTokens > 0 ? [["Embeddings", cost.embedding] as [string, number]] : []),
              ] as [string, number][]).map(([label, value]) => (
                <div key={label} className="ai-bar">
                  <span>{label}</span>
                  <span className="ai-bar-track"><span style={{ width: `${cost.monthly > 0 ? Math.max(1, (value / cost.monthly) * 100) : 0}%` }} /></span>
                  <b>{money(value, currency)}</b>
                </div>
              ))}
            </div>
          </section>
          </>}
          {comparison.length > 0 && <section className="card pad" aria-labelledby="ai-compare-title">
            <h3 id="ai-compare-title">Compare models with complete rates</h3>
            <p className="muted small">Showing {comparison.length} of {CHAT_MODELS.length} models, lowest cost first. Choose a model to see its breakdown.</p>
            <div className="plan-scroll">
              <table className="sheet-table ai-compare">
                <thead><tr><th scope="col">Model</th><th scope="col" className="num">A month</th><th scope="col" className="num">Per 1,000 requests</th><th scope="col" className="num">Against cheapest</th><th scope="col">Good for</th></tr></thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr key={row.model.id} className={row.model.id === modelId ? "ai-current" : undefined}>
                      <th scope="row"><button type="button" className="link-btn" onClick={() => setModelId(row.model.id)}>{row.model.label}</button></th>
                      <td className="num">{money(row.cost.monthly, currency)}</td>
                      <td className="num">{rate(row.cost.perThousandRequests, currency, 2)}</td>
                      <td className="num">{cheapest > 0 ? `${(row.cost.monthly / cheapest).toLocaleString(settings.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×` : "—"}</td>
                      <td className="muted small">{row.model.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              Microsoft {deployment(model, workload)} retail rates in {currency}{fetchedAt ? `, fetched ${date(fetchedAt)}` : ""}.{discountPct ? ` Totals include your ${discountPct}% MACC discount after caching and Batch.` : ""} Save the quote under <Link href="/estimates">Calculator estimates</Link>.
            </p>
          </section>}
        </>
      ) : null}

      <section className="card pad" aria-labelledby="ai-practices-title">
        <h2 id="ai-practices-title">Managing AI costs</h2>
        <p className="muted">Practices from Microsoft&apos;s guidance for Azure OpenAI and FinOps for AI.</p>
        <ol className="ai-practices">
          {PRACTICES.map((item) => (
            <li key={item.title}>
              <b>{item.title}</b>
              <span>{item.body}</span>
              {item.link ? <a href={item.link.href} target="_blank" rel="noreferrer">{item.link.title} ↗</a> : null}
            </li>
          ))}
        </ol>
        <p className="muted small">See how every figure in Meridian is worked out under <Link href="/engines">Cost engines</Link>.</p>
      </section>
    </div>
  );
}
