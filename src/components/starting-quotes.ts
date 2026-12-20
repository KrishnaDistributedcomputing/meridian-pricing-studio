"use client";

import { useCallback, useEffect, useState } from "react";
import { BATCH_SIZE, type ModelQuote, type ModelResult } from "@/lib/cost-models/types";

// Keep concurrent consumers on one public request per batch. Customized
// quotes and authenticated actions never go through this queue.
const pending = new Map<number, Promise<ModelResult[]>>();
const listeners = new Set<(quote: ModelQuote) => void>();

export function fetchBatch(index: number): Promise<ModelResult[]> {
  const active = pending.get(index);
  if (active) return active;
  const next = fetch("/api/cost-models?batch=" + index).then(async response => {
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data.results) ? data.results as ModelResult[] : [];
  }).catch(() => []).finally(() => pending.delete(index));
  pending.set(index, next);
  return next;
}

/** Pass the public models in catalog order so each ID maps to its API batch. */
export function useStartingQuotes(models: readonly { id: string }[], initial = "serverless-api") {
  const key = models.map(model => model.id).join(",");
  const [results, setResults] = useState<Record<string, ModelResult>>({});
  useEffect(() => {
    const ids = key.split(",").filter(Boolean);
    const batches = Array.from({ length: Math.ceil(ids.length / BATCH_SIZE) }, (_, i) => i);
    // Price the selected model or the homepage diagram alongside the first row.
    const target = new URLSearchParams(window.location.search).get("model") || initial;
    const priority = Math.floor(ids.indexOf(target) / BATCH_SIZE);
    if (priority > 0) batches.unshift(...batches.splice(priority, 1));
    let next = 0;
    let stopped = false;
    const refresh = (quote: ModelQuote) => {
      if (ids.includes(quote.id)) setResults(current => ({ ...current, [quote.id]: { id: quote.id, quote } }));
    };
    listeners.add(refresh);
    async function load() {
      while (next < batches.length && !stopped) {
        const batch = batches[next++];
        const start = batch * BATCH_SIZE;
        const received = await fetchBatch(batch);
        if (stopped) return;
        setResults(current => {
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
  }, [key, initial]);
  const update = useCallback((quote: ModelQuote) => listeners.forEach(listener => listener(quote)), []);
  return { results, update };
}
