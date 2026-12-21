import { useEffect, useRef, useState } from "react";
import type { Draft } from "@/lib/calculator-builder";
import type { QuoteState } from "@/lib/calculator/types";
import { api } from "../api";

// A quote is shared by duplicates. Client names, workload names, notes and diagram coordinates stay out of lookups.
export function usePrices(drafts: Draft[], currency: string) {
  const [results, setResults] = useState<Record<string, QuoteState>>({});
  const [refreshId, setRefreshId] = useState(0);
  const refreshKeys = useRef(new Set<string>());
  const keys = drafts.map(({ service, quantity, values, region }) =>
    JSON.stringify({ currency, service: service.id, quantity, values, region }));
  const missing = JSON.stringify([...new Set(keys.filter((k) => !results[k]))].sort());

  useEffect(() => {
    const entries: string[] = JSON.parse(missing);
    if (!entries.length) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      // Complete one small batch at a time. The next effect handles the rest.
      const batch = entries.slice(0, 10);
      let response: QuoteState[];
      const timeout = window.setTimeout(() => controller.abort("timeout"), 55000);
      try {
        const refresh = batch.some((key) => refreshKeys.current.has(key));
        const body = JSON.stringify({ currency, refresh, drafts: batch.map((key) => JSON.parse(key)) });
        const data = await api<{ results: QuoteState[] }>("/api/calculator/quote", {
          method: "POST", body, signal: controller.signal,
        });
        if (data.results?.length !== batch.length) throw new Error("Incomplete pricing response. Try again.");
        response = data.results;
      } catch (err) {
        const error = controller.signal.reason === "timeout" ? "Azure price lookup timed out." :
          err instanceof Error ? err.message : "Pricing unavailable.";
        response = batch.map(() => ({ error }));
      } finally {
        window.clearTimeout(timeout);
      }
      if (controller.signal.aborted && controller.signal.reason !== "timeout") return;
      batch.forEach((key) => refreshKeys.current.delete(key));
      setResults((previous) => ({ ...previous, ...Object.fromEntries(batch.map((key, i) => [key, response[i]])) }));
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [currency, missing, refreshId]);

  return {
    states: keys.map((k) => results[k] ?? {}),
    refresh: () => {
      refreshKeys.current = new Set(keys);
      setResults({});
      setRefreshId((id) => id + 1);
    },
  };
}
