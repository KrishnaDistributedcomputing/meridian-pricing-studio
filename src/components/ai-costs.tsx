"use client";

import { CurrencyReview } from "./currency-review";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AI_MODELS, aiCost, batchBasis, deployment, MIN_CACHE_TOKENS, parseAiDiscount, WORKLOAD_PRESETS, type AiWorkload, type TokenRates } from "@/lib/ai/cost";
import { regionsByGeography } from "@/lib/azure/regions";
import { currencyForRegion } from "@/lib/azure/region-currency";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";
import { useDisplayFormat } from "@/lib/display-client";
import { LEARN } from "@/lib/learn-links";
import { CostField, CostHelpToggle } from "./cost-field";
import styles from "./ai-costs.module.css";
import { aiBounds, OPTIONS, validAiQuantity } from "@/lib/ai/quote-input";
import { AiSaveQuote, resumeAiQuote } from "./ai-save-quote";

const quantityKeys = Object.keys(OPTIONS) as (keyof AiWorkload)[];
const DISCOUNTS = [
  { value: "", label: "Retail price" },
  ...[5, 10, 15, 20, 25, 30, 35, 50].map(value => ({ value, label: value + "%" })),
];
const REGION_GROUPS = regionsByGeography().filter(group => group.geography !== "Global");
const CHAT_MODELS = AI_MODELS.filter((model) => model.kind === "chat");
const EMBED_MODELS = AI_MODELS.filter((model) => model.kind === "embedding");

function activeDays(days: number) {
  if (days === 22) return "22 days · Weekdays";
  if (days === 30) return "30 days · Typical month";
  return days === 1 ? "1 day" : days + " days";
}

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
  const { money, rate, dateTime, settings } = useDisplayFormat();
  const number = (value: number) => Number.isFinite(value) ? value.toLocaleString(settings.locale) : "—";
  const [presetId, setPresetId] = useState(WORKLOAD_PRESETS[0].id);
  const [modelId, setModelId] = useState("gpt-5-mini");
  const [embeddingId, setEmbeddingId] = useState("embed-3-small");
  const [region, setRegion] = useState("eastus");
  // Preferences can arrive after hydration. Manual, region and draft choices take priority.
  const [chosenCurrency, setCurrency] = useState<CurrencyCode>();
  const currency = chosenCurrency ?? settings.currency ?? "USD";
  const [discount, setDiscount] = useState("");
  const discountPct = parseAiDiscount(discount);
  const [entered, setWorkload] = useState<AiWorkload>({ requestsPerDay: 5000, daysPerMonth: 30, ...WORKLOAD_PRESETS[0].workload });
  // Preserve the cache setting while typing through a temporary short prompt.
  const shortPrompt = entered.inputTokens < MIN_CACHE_TOKENS;
  const workload = useMemo(() => shortPrompt ? { ...entered, cachedPct: 0 } : entered, [entered, shortPrompt]);
  const invalid = quantityKeys.filter(key => !validAiQuantity(key, workload[key]));
  const valid = invalid.length === 0;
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

  const [refresh, setRefresh] = useState<{ previous: TokenRates | null }>();
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setPrices(null);
    setError("");
    fetch(`/api/ai/prices?region=${region}&currency=${currency}`, {
      method: refresh ? "POST" : "GET", signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Prices could not be loaded.");
        if (body.region !== region || body.currency !== currency || !body.rates || body.source === "stale" || (refresh && body.source !== "live")) {
          throw new Error("Current token prices are unavailable for this region. Select another region or try again later.");
        }
        if (!controller.signal.aborted) {
          setPrices({ region, currency, rates: body.rates });
          setFetchedAt(body.fetchedAt ?? null);
        }
      })
      .catch((reason: unknown) => !controller.signal.aborted && setError(reason instanceof Error ? reason.message : "Prices could not be loaded."));
    return () => controller.abort();
  }, [region, currency, refresh]);

  const set = (patch: Partial<AiWorkload>) => setWorkload((current) => ({ ...current, ...patch }));
  const pickPreset = (id: string) => {
    const preset = WORKLOAD_PRESETS.find((item) => item.id === id)!;
    setPresetId(id);
    setWorkload((current) => ({ ...current, ...preset.workload }));
  };
  const model = AI_MODELS.find((item) => item.id === modelId)!;
  const embeddingModel = AI_MODELS.find((item) => item.id === embeddingId)!;
  const before = refresh?.previous && valid && discountPct !== null
    ? aiCost(model, workload, refresh.previous, embeddingModel, discountPct) : null;
  const cost = rates && valid && discountPct !== null ? aiCost(model, workload, rates, embeddingModel, discountPct) : null;
  const comparison = useMemo(() => {
    if (!rates || !valid || discountPct === null) return [];
    return CHAT_MODELS.flatMap((item) => {
      const result = aiCost(item, workload, rates, embeddingModel, discountPct);
      return result.priced ? [{ model: item, cost: result }] : [];
    })
      .sort((a, b) => a.cost.monthly - b.cost.monthly);
  }, [rates, workload, embeddingModel, discountPct, valid]);
  const cheapest = comparison[0]?.cost.monthly ?? 0;
  const preset = WORKLOAD_PRESETS.find((item) => item.id === presetId)!;
  const monthlyRequests = workload.requestsPerDay * workload.daysPerMonth;
  const tokens = (n: number) => n ? number(n) + " tokens" : "None";
  const percent = (n: number) => n ? n + "%" : "None";
  function quantity(key: keyof AiWorkload, label: string, help: string, example: string, format = number) {
    const [min, max] = aiBounds[key];
    const value = workload[key];
    const update = (n: number) => set({ [key]: n });
    const disabled = key === "cachedPct" && shortPrompt;
    return <CostField key={key + (key === "requestsPerDay" ? "" : presetId) + disabled}
      label={label} help={help} example={example}
      presets={OPTIONS[key].map(n => ({ value: n, label: format(n) }))} onPick={raw => update(Number(raw))}>
      <input type="number" className="text-input" inputMode="numeric" required min={min} max={max} step={1}
        disabled={disabled} value={Number.isFinite(value) ? value : ""}
        aria-invalid={invalid.includes(key)} aria-describedby={invalid.includes(key) ? "ai-limit-" + key : undefined}
        onChange={e => update(e.target.valueAsNumber)} />
    </CostField>;
  }

  return (
    <div className="page ai-costs">
      <header className="page-head">
        <div>
          <div className="kicker">AI cost management</div>
          <h1>AI costs</h1>
          <p>Compare Azure OpenAI models in Microsoft Foundry. Estimate token charges using regional retail prices, prompt caching, Batch usage and your negotiated discount.</p>
        </div>
        <div className="btn-row">
          <button className="btn" type="button" disabled={!rates && !error}
            onClick={() => setRefresh({ previous: rates ?? refresh?.previous ?? null })}>
            {error ? "Retry Azure prices" : "Refresh Azure prices"}
          </button>
          <button className="btn primary" type="button" disabled={!cost?.priced}
            onClick={() => setQuoteName(preset.label + " · " + model.label)}>Save quote</button>
        </div>
      </header>
      {quoteName !== null && discountPct !== null && cost?.priced && <AiSaveQuote
        input={{ presetId, modelId, embeddingId, region, currency, discountPct, workload }} cost={cost} initialName={quoteName}
        close={() => setQuoteName(null)}
        updateRates={next => {
          // The save check covers only this quote's meters. Avoid attributing
          // that timestamp to other models in the comparison.
          setPrices({ region, currency, rates: { ...rates, ...next } });
          setFetchedAt(null);
        }}
      />}

      <section className="card pad ai-form" data-cost-section aria-labelledby="ai-form-title">
        <div className={styles.heading}>
          <h2 id="ai-form-title">Describe the workload</h2>
          <CostHelpToggle />
        </div>
        <div className="ai-fields">
          <CostField label="What it does" help="Choose a starting task. This resets token, cache, Batch and search assumptions."
            example="Choose Search over documents for a bot that answers from staff policies.">
            <select className="text-input" value={presetId} onChange={(event) => pickPreset(event.target.value)}>
              {WORKLOAD_PRESETS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </CostField>
          <CostField label="Model" help="The model sets the input and output rates. Compare the same workload below."
            example="Try GPT-5 mini for a support pilot and check answer quality.">
            <select className="text-input" value={modelId} onChange={(event) => setModelId(event.target.value)}>
              {CHAT_MODELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </CostField>
          {quantity("requestsPerDay", "Requests a day", "Count each call to the chat model. One task can make several calls.",
            "1,000 tickets × 5 calls per ticket = 5,000 requests a day.")}
          <CostField label="Days a month" help="Count the days with this traffic. The annual estimate repeats this month 12 times."
            example={number(workload.requestsPerDay) + " requests × " + number(workload.daysPerMonth) + (workload.daysPerMonth === 1 ? " day" : " days") + " = " + number(monthlyRequests) + " a month."}>
            <select className="text-input" value={workload.daysPerMonth} onChange={event => set({ daysPerMonth: Number(event.target.value) })}>
              {OPTIONS.daysPerMonth.map(day => <option key={day} value={day}>{activeDays(day)}</option>)}
            </select>
          </CostField>
          {quantity("inputTokens", "Prompt size", "Average input tokens per call, including instructions, history, retrieved text and the question.",
            "500 instruction tokens + 1,000 from history and the question = 1,500.", tokens)}
          {quantity("outputTokens", "Answer size", "Average billed output tokens per call, including reasoning tokens where applicable.",
            "300 reply tokens + 100 reasoning tokens = 400 output tokens.", tokens)}
          {quantity("cachedPct", "Prompt served from cache", "Share of input tokens reused across calls. A hit requires at least 1,024 identical starting tokens.",
            "30,000 cached out of 100,000 input tokens means 30%.", percent)}
          {quantity("batchPct", "Sent through Batch", "Share of requests that can wait for a later response. Those calls use Global Batch rates.",
            "If 500 of 1,000 calls run overnight in Batch, choose 50%.", percent)}
          {quantity("embeddingTokens", "Embedding tokens per request", "Average tokens sent separately for search on each call. Choose None to skip embeddings.",
            "Two search queries of 75 tokens each add 150 embedding tokens per request.", tokens)}
          {workload.embeddingTokens > 0 ? (
            <CostField label="Embedding model" help="This model turns a question into numbers to find similar passages. Search tokens cost extra."
              example={number(workload.embeddingTokens) + " tokens × " + number(monthlyRequests) + " calls = " + number(workload.embeddingTokens * monthlyRequests) + " embedding tokens a month."}>
              <select className="text-input" value={embeddingId} onChange={(event) => setEmbeddingId(event.target.value)}>
                {EMBED_MODELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </CostField>
          ) : null}
        </div>
        {shortPrompt && <p className="muted small">Caching is off for prompts under 1,024 tokens.</p>}
        {workload.batchPct > 0 && <p className="muted small">{batchBasis(model, workload)}</p>}
        <div className={"ai-fields ai-pricing " + styles.pricing}>
          <CostField label="Region" help="Choose the Azure region for your deployment. Model and Batch rates vary by region."
            example="Canada Central loads its regional prices and selects CAD.">
            <select className="text-input" value={region} onChange={(event) => {
              const next = event.target.value;
              setRefresh(undefined);
              setRegion(next);
              setCurrency(currencyForRegion(next));
            }}>
              {REGION_GROUPS.map(group => (
                <optgroup key={group.geography} label={group.geography}>
                  {group.regions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>
              ))}
            </select>
          </CostField>
          <CostField label="Currency" help="Choose the currency for this quote. Changing regions resets it to the regional default."
            example="Keep Canada Central selected and choose USD for a US budget.">
            <select className="text-input" value={currency} onChange={event => { setRefresh(undefined); setCurrency(event.target.value as CurrencyCode); }}>
              {CURRENCIES.map(code => <option key={code}>{code}</option>)}
            </select>
          </CostField>
          <CostField label="MACC discount (%) · optional" help="Use only a negotiated discount that covers all token charges, including embeddings."
            example={"10% off " + money(1000, currency) + " leaves " + money(900, currency) + "."}
            presets={DISCOUNTS} onPick={setDiscount}>
            <input className="text-input" type="text" inputMode="decimal" autoComplete="off" placeholder="0"
              aria-invalid={discountPct === null} aria-describedby="ai-discount-note" value={discount}
              onChange={event => setDiscount(event.target.value)} />
          </CostField>
          {discountPct === null ? (
            <p id="ai-discount-note" className="small" role="alert">Enter 0 to 100% with up to two decimal places, or leave blank.</p>
          ) : discountPct > 0 && cost?.priced ? (
            <div id="ai-discount-note" className="small" role="status">
              <span className="muted">Before discount {money(cost.retailMonthly, currency)}</span>
              <strong>You save {money(cost.discountAmount, currency)}/month</strong>
            </div>
          ) : (
            <p id="ai-discount-note" className="muted small">Choose Retail price unless your agreement confirms a discount. Meridian applies it once after caching and Batch savings.</p>
          )}
        </div>
      </section>

      {invalid.map(key => <p key={key} id={"ai-limit-" + key} role="alert" className="warn">
        {({ requestsPerDay: "Requests a day", inputTokens: "Prompt size", outputTokens: "Answer size", cachedPct: "Prompt cache",
          batchPct: "Batch share", embeddingTokens: "Embedding tokens", daysPerMonth: "Days per month" })[key]} requires a whole number
        from {number(aiBounds[key][0])} to {number(aiBounds[key][1])}.
      </p>)}
      {error ? <p role="alert" className="warn">{error} Use Retry Azure prices to keep your workload.</p> : null}
      {refresh && cost?.priced && <p role="status" className="card pad">
        {before?.priced ? <>Before {money(before.monthly, currency)} · Now {money(cost.monthly, currency)} · Change {money(cost.monthly - before.monthly, currency)} per month</>
          : <>Azure prices refreshed for {model.label}.</>}
      </p>}
      {!rates && !error ? <p className="muted">Loading Microsoft&apos;s token prices…</p> : null}

      {cost ? (
        <>
          {!cost.priced ? <p className="warn" role="alert">Missing {currency} rates for {cost.missing.join(", ")}. {cost.missing.some(rate => rate.includes("Batch")) ? "Set Sent through Batch to None or choose another model or region." : "Choose another model, currency or region to see a complete estimate."}</p> : <>
          <dl className="roi-kpis ai-kpis">
            <div><dt>A month</dt><dd>{money(cost.monthly, currency)}</dd></div>
            <div><dt>A year</dt><dd>{money(cost.annual, currency)}</dd></div>
            <div><dt>Per 1,000 requests</dt><dd>{rate(cost.perThousandRequests, currency, 2)}</dd></div>
            <div><dt>Requests a month</dt><dd>{number(cost.monthlyRequests)}</dd></div>
            <div><dt>Saved by caching and Batch</dt><dd className="roi-pos">{money(cost.saved, currency)}</dd></div>
          </dl>
          <CurrencyReview from={currency} rows={[["Monthly",cost.monthly],["Annual",cost.annual],["Per 1,000 requests",cost.perThousandRequests]]}/>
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
              Microsoft {deployment(model, workload)} retail rates in {currency}{fetchedAt ? `, fetched ${dateTime(fetchedAt)}` : ""}.{discountPct ? ` Totals include your ${discountPct}% MACC discount after caching and Batch.` : ""} Save the quote under <Link href="/estimates">Calculator estimates</Link>.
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
