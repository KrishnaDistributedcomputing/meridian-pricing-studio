import type { PlanningExample } from "@/app/(studio)/assistant/examples";
import { decimalAdd, decimalSubtract } from "@/lib/estimates/money";

export function sampleArguments(example: PlanningExample) {
  const { id, region, secondaryRegion, currency, quantities, rtoMinutes, rpoMinutes } = example;
  return { architectureId: id, region, ...(secondaryRegion && { secondaryRegion }), currency, quantities,
    environment: "production", rtoMinutes, rpoMinutes, section: "summary" };
}

type Amount = string | null;
type Line = { lineId: string; service: string; sku: string; region: string; meter: string;
  monthly: Amount; upfront: Amount; asOf: string; status: string };
type Summary = {
  quantities: Record<string, number>; defaultsUsed: string[];
  targets: { secondaryRegion: string | null; rtoMinutes: number; rpoMinutes: number };
  pricedSubtotal: Amount; totals: { monthly: Amount; upfront: Amount; annual: Amount };
  lines: Line[]; componentCount: number; flowCount: number;
  steps: { stepId: string; phase: string; ownerRole: string }[]; readiness: string; blockers: string[];
};
type Result = {
  section: string; executionEnabled: boolean; architectureId: string; region: string; currency: string; environment: string;
  coverage: "complete" | "partial" | "unavailable"; warnings: string[]; exclusions: string[]; summary: Summary;
};

const valid = (s: Amount): s is string => typeof s === "string" && /^\d{1,32}(?:\.\d{1,20})?$/.test(s);
const matches = (value: Amount, sum: string) => valid(value) && Number(decimalSubtract(value, sum)) === 0;

// Keep the planning total hidden when any rates are missing. Reconcile the
// original decimal strings, before rounding individual lines for display.
function reconciles({ coverage, warnings, summary }: Result) {
  const { lines, pricedSubtotal, totals } = summary;
  const priced: string[] = [], upfront: string[] = [];
  for (const line of lines) {
    if (line.status === "unavailable" && line.monthly === null && line.upfront === null) continue;
    if (!["priced", "included"].includes(line.status) || !valid(line.monthly) || !valid(line.upfront)) return false;
    priced.push(line.monthly);
    upfront.push(line.upfront);
  }
  const sum = decimalAdd(priced);
  if (priced.length ? !matches(pricedSubtotal, sum) : pricedSubtotal !== null) return false;
  if (!priced.length || priced.length < lines.length || warnings.length) {
    return coverage === (priced.length ? "partial" : "unavailable") &&
      totals.monthly === null && totals.annual === null && totals.upfront === null;
  }
  return coverage === "complete" && matches(totals.monthly, sum) && matches(totals.upfront, decimalAdd(upfront)) &&
    matches(totals.annual, decimalAdd(Array<string>(12).fill(sum)));
}

export function checkedPlan(data: Result, example: PlanningExample): Result {
  const s = data?.summary;
  if (data?.executionEnabled !== false || data.section !== "summary" || data.environment !== "production" ||
      data.architectureId !== example.id || data.region !== example.region || data.currency !== example.currency ||
      !Array.isArray(s?.lines) || !s.totals || !s.steps?.length || !Array.isArray(s.steps) ||
      !Array.isArray(s.defaultsUsed) || !Array.isArray(s.blockers) || !Array.isArray(data.warnings) || !Array.isArray(data.exclusions) ||
      s.targets?.rtoMinutes !== example.rtoMinutes || s.targets.rpoMinutes !== example.rpoMinutes ||
      s.targets.secondaryRegion !== (example.secondaryRegion ?? null) ||
      Object.entries(example.quantities).some(([k, v]) => s.quantities?.[k] !== v)) {
    throw new Error("The returned plan did not match the example. Please retry.");
  }
  if (!reconciles(data) || example.id === "expressroute" && data.coverage === "complete") {
    throw new Error("The cost lines and totals could not be verified. Please retry before using this estimate.");
  }
  return data;
}
