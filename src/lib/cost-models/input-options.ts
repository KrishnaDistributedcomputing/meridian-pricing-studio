import type { ModelInput } from "./types";
import { validQuantity } from "./controls";

// Examples are handoff cities from the provider directory, never Azure regions.
export const zoneExamples = ["Toronto, London", "Mumbai, Tokyo", "Dubai, São Paulo", "Queretaro"];
const examples: Record<string, number[]> = {
  "Azure outbound · Blob reads (GB)": [100, 500, 1000, 2000, 5000, 10000, 50000, 100000],
  "Azure inbound · Blob writes (GB)": [10, 100, 500, 1000, 2000, 5000, 10000, 50000],
  "AKS application nodes": [1, 2, 4, 5, 6, 8, 12, 20, 40],
  "Session hosts": [1, 5, 10, 16, 20, 21, 30, 50, 100, 200],
  "Average Blob storage (GB)": [100, 500, 1000, 2000, 5000, 10000, 50000, 100000],
  "Log ingestion (GB)": [1, 5, 10, 20, 50, 100, 500, 1000],
  "Additional audit logs (GB)": [10, 20, 50, 100, 500, 1000],
  "Additional private endpoints": [1, 2, 3, 4, 5, 10, 20],
  "Key Vault operations (10,000s)": [1, 5, 10, 50, 100, 500, 1000],
  "Recovery copy (GB)": [100, 500, 1000, 2000, 5000, 10000, 50000, 100000],
  "Cosmos DB throughput (RU/s)": [400, 800, 1000, 2000, 4000, 10000, 20000],
};

// Keep small ranges exhaustive. For wide ranges offer a few values around
// the starting design while leaving the full valid range available in Custom.
export function inputOptions(input: ModelInput) {
  const { label, min, step, max, initial } = input;
  const count = Math.floor((max - min) / step) + 1;
  if (count <= 12) return { values: Array.from({ length: count }, (_, i) => min + step * i), custom: false };
  const near = (n: number) => min + Math.round((n - min) / step) * step;
  const sample = examples[label] ?? (label.includes("Hours per") || label.includes("hours per")
    ? [80, 160, 320, 500, 730]
    : [min + step, near(initial / 4), near(initial / 2), near(initial * 1.5), initial * 2, initial * 5, initial * 10]);
  const values = [...new Set([min, initial, ...sample])].filter(n => validQuantity(input, n)).sort((a,b) => a - b);
  return { values, custom: true };
}

export function choiceLabel(input: ModelInput, value: number, locale: string) {
  if (input.label === "ExpressRoute circuits") return value === 1 ? "1 circuit · 2 links" : "2 circuits · 4 links";
  if (input.label === "ExpressRoute billing zone") return "Zone " + value + " · " + zoneExamples[value - 1];
  if (value === 0) return "0 · None";
  const units = input.label.match(/\((GB|TB|RU\/s)\)$/)?.[1];
  const formatted = value.toLocaleString(locale);
  if (input.label === "Key Vault operations (10,000s)") return formatted + " · " + (value * 10000).toLocaleString(locale) + " operations";
  const amount = units ? formatted + " " + units : formatted;
  return value === input.initial ? amount + " · Starting value" : amount;
}
