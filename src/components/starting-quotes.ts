"use client";

import { useCallback, useEffect, useState } from "react";
import { matchesQuote } from "@/lib/architecture/comparison";
import { BATCH_SIZE, type StartingModel, type ModelQuote, type ModelResult } from "@/lib/cost-models/types";
import type { CurrencyCode } from "@/lib/pricing/types";
import { asCurrency, withCurrency } from "@/lib/cost-models/currency";
import { useDisplayFormat } from "@/lib/display-client";

// The diagram and the model list share a page-local override. Leave account preferences untouched.
const currencyEvent = "meridian:starting-currency";
export function useStartingCurrency() {
  const { settings } = useDisplayFormat();
  const [choice, setChoice] = useState<CurrencyCode>();
  useEffect(() => {
    const read = () => setChoice(asCurrency(new URLSearchParams(window.location.search).get("currency")));
    read();
    window.addEventListener("popstate", read);
    window.addEventListener(currencyEvent, read);
    return () => {
      window.removeEventListener("popstate", read);
      window.removeEventListener(currencyEvent, read);
    };
  }, []);
  function change(next: CurrencyCode) {
    history.replaceState(history.state, "", location.pathname + withCurrency(location.search, next) + location.hash);
    window.dispatchEvent(new Event(currencyEvent));
  }
  return { currency: choice ?? settings.currency, query: choice ? withCurrency("", choice) : "", change };
}

// Keep concurrent consumers on one public request per batch. Customized
// quotes and authenticated actions never go through this queue.
const pending = new Map<string, Promise<ModelResult[]>>();
const listeners = new Set<(quote: ModelQuote) => void>();

export function fetchBatch(index: number, currency: CurrencyCode = "USD"): Promise<ModelResult[]> {
  const url = "/api/cost-models?batch=" + index + (currency === "USD" ? "" : "&currency=" + currency);
  const active = pending.get(url);
  if (active) return active;
  const next = fetch(url).then(async response => {
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data.results) ? data.results as ModelResult[] : [];
  }).catch(() => []).finally(() => pending.delete(url));
  pending.set(url, next);
  return next;
}

/** Pass the public models in catalog order so each ID maps to its API batch. */
export function useStartingQuotes(models: readonly StartingModel[], initial = "serverless-api", currency: CurrencyCode = "USD") {
  const key = models.map(model => model.id).join(",");
  const [batchState, setBatchState] = useState<{currency: CurrencyCode; results: Record<string, ModelResult>}>({currency, results: {}});
  const results: Record<string, ModelResult> = batchState.currency === currency ? batchState.results : {};
  useEffect(() => {
    const merge = (apply: (current: Record<string, ModelResult>) => Record<string, ModelResult>) =>
      setBatchState(state => ({currency, results: apply(state.currency === currency ? state.results : {})}));
    const ids = key.split(",").filter(Boolean);
    const batches = Array.from({ length: Math.ceil(ids.length / BATCH_SIZE) }, (_, i) => i);
    // Price the selected model or the homepage diagram alongside the first row.
    const target = new URLSearchParams(window.location.search).get("model") || initial;
    const priority = Math.floor(ids.indexOf(target) / BATCH_SIZE);
    if (priority > 0) batches.unshift(...batches.splice(priority, 1));
    let next = 0;
    let stopped = false;
    const refresh = (quote: ModelQuote) => {
      if ((quote.currency ?? "USD") === currency && ids.includes(quote.id)) {
        merge(current => ({ ...current, [quote.id]: { id: quote.id, quote } }));
      }
    };
    listeners.add(refresh);
    async function load() {
      while (next < batches.length && !stopped) {
        const batch = batches[next++];
        const start = batch * BATCH_SIZE;
        const received = await fetchBatch(batch, currency);
        if (stopped) return;
        merge(current => {
          const updates = { ...current };
          for (const id of ids.slice(start, start + BATCH_SIZE)) {
            const result = received.find(item => item.id === id);
            if (!current[id]?.quote) updates[id] = result ?? { id, error: "Unavailable" };
          }
          return updates;
        });
      }
    }
    void load();
    void load();
    return () => { stopped = true; listeners.delete(refresh); };
  }, [key, initial, currency]);
  const update = useCallback((quote: ModelQuote) => listeners.forEach(listener => listener(quote)), []);
  // All consumers, including the landing diagram and architecture tiles, must
  // see a complete default bill or fall back to the entire dated example.
  const verified: Record<string, ModelResult> = {};
  let nextExpiry = Infinity;
  for (const model of models) {
    const { id } = model;
    const result = results[id];
    if (!result) continue;
    const quote = result.quote;
    const expiry = quote ? Date.parse(quote.pricedAt) + 6 * 3600000 : 0;
    if (expiry > Date.now() && matchesQuote(quote, model, model.inputs.map(i => i.initial), undefined, currency)) {
      verified[id] = result;
      nextExpiry = Math.min(nextExpiry, expiry);
    } else verified[id] = { id, error: result.error || "Check prices" };
  }
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const timer = setTimeout(() => setBatchState(current => ({...current})), Math.max(1, nextExpiry - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [nextExpiry]);
  return { results: verified, update };
}
