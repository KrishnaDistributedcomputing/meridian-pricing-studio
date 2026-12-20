"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AI_MODELS, aiCost, WORKLOAD_PRESETS, type AiWorkload, type TokenRates } from "@/lib/ai/cost";
import { REGIONS } from "@/lib/azure/regions";
import { useDisplayFormat } from "@/lib/display-client";
import { LEARN } from "@/lib/learn-links";
import { Field } from "./ui";
import { OPTIONS } from "@/lib/ai/quote-input";
import { AiSaveQuote, resumeAiQuote } from "./ai-save-quote";

const { requestsPerDay: REQUESTS, inputTokens: PROMPT, outputTokens: ANSWER, cachedPct: CACHED, batchPct: BATCH } = OPTIONS;
const CHAT_MODELS = AI_MODELS.filter((model) => model.kind === "chat");
const EMBED_MODELS = AI_MODELS.filter((model) => model.kind === "embedding");

const PRACTICES: { title: string; body: string; link?: (typeof LEARN)[keyof typeof LEARN] }[] = [
  { title: "Pick the smallest model that does the job", body: "Mini and nano models cost a tenth or less of the flagship. Test quality on your own prompts, and route only the hard requests to a large model.", link: LEARN.aiCosts },
  { title: "Keep prompts short and answers capped", body: "Input is paid on every call: trim system prompts, history and retrieved passages. Set max output tokens; output usually costs 4 to 8 times input." },
  { title: "Put the fixed part of the prompt first", body: "Prompt caching bills a repeated prefix at the cached rate, often a tenth of input. Keep instructions and tools at the start and the changing text at the end.", link: LEARN.aiCaching },
  { title: "Batch anything that can wait", body: "The Batch API takes work due within 24 hours at half the standard price: document processing, evaluations, nightly enrichment.", link: LEARN.aiBatch },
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
  const [workload, setWorkload] = useState<AiWorkload>({ requestsPerDay: 5000, daysPerMonth: 30, ...WORKLOAD_PRESETS[0].workload });
  const [prices, setPrices] = useState<{ region: string; rates: TokenRates } | null>(null);
  const rates = prices?.region === region ? prices.rates : null;
  const [quoteName, setQuoteName] = useState<string | null>(null);
  useEffect(() => {
    const draft = resumeAiQuote();
    if (!draft) return;
    setPresetId(draft.input.presetId);
    setModelId(draft.input.modelId);
    setEmbeddingId(draft.input.embeddingId);
    setRegion(draft.input.region);
    setWorkload(draft.input.workload);
    setQuoteName(draft.name);
  }, []);

  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setPrices(null);
    setError("");
    fetch(`/api/ai/prices?region=${region}&currency=USD`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Prices could not be loaded.");
        if (body.region !== region || body.currency !== "USD" || !body.rates || body.source === "stale") {
          throw new Error("Current token prices are unavailable for this region. Select another region or try again later.");
        }
        if (live) {
          setPrices({ region, rates: body.rates });
          setFetchedAt(body.fetchedAt ?? null);
        }
      })
      .catch((reason: unknown) => live && setError(reason instanceof Error ? reason.message : "Prices could not be loaded."));
    return () => {
      live = false;
    };
  }, [region]);

  const set = (patch: Partial<AiWorkload>) => setWorkload((current) => ({ ...current, ...patch }));
  const pickPreset = (id: string) => {
    const preset = WORKLOAD_PRESETS.find((item) => item.id === id)!;
    setPresetId(id);
    setWorkload((current) => ({ ...current, ...preset.workload }));
  };
  const model = AI_MODELS.find((item) => item.id === modelId)!;
  const embeddingModel = AI_MODELS.find((item) => item.id === embeddingId)!;
  const cost = rates ? aiCost(model, workload, rates, embeddingModel) : null;
  const comparison = useMemo(() => {
    if (!rates) return [];
    return CHAT_MODELS.flatMap((item) => {
      const result = aiCost(item, workload, rates, embeddingModel);
      return result.priced ? [{ model: item, cost: result }] : [];
    })
      .sort((a, b) => a.cost.monthly - b.cost.monthly);
  }, [rates, workload, embeddingModel]);
  const cheapest = comparison[0]?.cost.monthly ?? 0;
  const preset = WORKLOAD_PRESETS.find((item) => item.id === presetId)!;
  const select = (value: number, options: number[], format: (value: number) => string, onPick: (value: number) => void) => (
    <select className="text-input" value={value} onChange={(event) => onPick(Number(event.target.value))}>
      {options.map((option) => <option key={option} value={option}>{format(option)}</option>)}
    </select>
  );

  return (
    <div className="page ai-costs">
      <header className="page-head">
        <div>
          <div className="kicker">AI cost management</div>
          <h1>AI costs</h1>
          <p>What a generative AI workload costs a month on Azure OpenAI. Describe the work, and every model is priced on it from Microsoft&apos;s live list prices, with prompt caching and the Batch API taken into account.</p>
        </div>
        <button className="btn primary" type="button" disabled={!cost?.priced}
          onClick={() => setQuoteName(preset.label + " · " + model.label)}>Save quote</button>
      </header>
      {quoteName !== null && cost?.priced && <AiSaveQuote
        input={{ presetId, modelId, embeddingId, region, workload }} cost={cost} initialName={quoteName}
        close={() => setQuoteName(null)}
        updateRates={next => setPrices({ region, rates: { ...rates, ...next } })}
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
            {select(workload.inputTokens, PROMPT, (value) => `${number(value)} tokens`, (inputTokens) => set({ inputTokens }))}
          </Field>
          <Field label="Answer size" hint="Tokens returned per request. Reasoning models also bill their hidden reasoning tokens as output, so allow more.">
            {select(workload.outputTokens, ANSWER, (value) => `${number(value)} tokens`, (outputTokens) => set({ outputTokens }))}
          </Field>
          <Field label="Prompt served from cache" hint="Share of each prompt that repeats exactly from the start, such as fixed instructions. It bills at the cached rate.">
            {select(workload.cachedPct, CACHED, (value) => (value ? `${value}%` : "None"), (cachedPct) => set({ cachedPct }))}
          </Field>
          <Field label="Sent through Batch" hint="Share of requests that can wait up to 24 hours. Batch bills at half price.">
            {select(workload.batchPct, BATCH, (value) => (value ? `${value}%` : "None"), (batchPct) => set({ batchPct }))}
          </Field>
          {workload.embeddingTokens > 0 ? (
            <Field label="Embedding model" hint={number(workload.embeddingTokens) + " embedding tokens per request for search."}>
              <select className="text-input" value={embeddingId} onChange={(event) => setEmbeddingId(event.target.value)}>
                {EMBED_MODELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </Field>
          ) : null}
          <Field label="Region" hint="Global Standard deployments are priced the same in most regions; data residency may require a regional or data zone deployment.">
            <select className="text-input" value={region} onChange={(event) => setRegion(event.target.value)}>
              {REGIONS.filter((item) => item.featured).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Field>
        </div>
      </section>

      {error ? <p className="warn">{error}</p> : null}
      {!rates && !error ? <p className="muted">Loading Microsoft&apos;s token prices…</p> : null}

      {cost ? (
        <>
          {!cost.priced ? <p className="warn" role="alert">Missing rates for {cost.missing.join(", ")}. Choose another model or region to see a complete estimate.</p> : <>
          <dl className="roi-kpis ai-kpis">
            <div><dt>A month</dt><dd>{money(cost.monthly, "USD")}</dd></div>
            <div><dt>A year</dt><dd>{money(cost.monthly * 12, "USD")}</dd></div>
            <div><dt>Per 1,000 requests</dt><dd>{rate(cost.perThousandRequests, "USD", 2)}</dd></div>
            <div><dt>Requests a month</dt><dd>{number(cost.monthlyRequests)}</dd></div>
            <div><dt>Saved by caching and Batch</dt><dd className="roi-pos">{money(cost.saved, "USD")}</dd></div>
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
                  <b>{money(value, "USD")}</b>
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
                      <td className="num">{money(row.cost.monthly, "USD")}</td>
                      <td className="num">{rate(row.cost.perThousandRequests, "USD", 2)}</td>
                      <td className="num">{cheapest > 0 ? `${(row.cost.monthly / cheapest).toLocaleString(settings.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×` : "—"}</td>
                      <td className="muted small">{row.model.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              Microsoft retail list prices for Global Standard deployments in USD{fetchedAt ? `, fetched ${date(fetchedAt)}` : ""}. Save a retail quote under <Link href="/estimates">Calculator estimates</Link>. For agreement pricing or provisioned throughput, upload an Azure Pricing Calculator export.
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
