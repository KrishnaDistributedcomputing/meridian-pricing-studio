import "server-only";

import { AI_MODELS } from "./ai/cost";
import { tokenPrices } from "./ai/token-prices";
import { avdRetail } from "./avd/retail";
import { unitsPerUsd } from "./azure/resolve";
import { newDraft, SERVICES } from "./calculator-builder";
import { quoteBatch } from "./calculator/quote";
import type { DemoPrices } from "./demo-rates";
import { missingFabricRates, pilot } from "./fabric/engine";
import { fabricRates } from "./fabric/retail";
import { HOURS_PER_MONTH } from "./pricing/types";

const region = "canadacentral";
// Canada Central lacks the three Batch meters. Keep all six rates together.
const aiRegion = "eastus";
const currency = "USD";

function positive(value?: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

async function applicationRates() {
  const vm = newDraft(SERVICES.find(item => item.id === "vm")!, region);
  const disk = newDraft(SERVICES.find(item => item.id === "disk")!, region);
  Object.assign(vm.values, { sku: "Standard_D4s_v5", os: "Linux", hours: String(HOURS_PER_MONTH), osDisk: "Price separately" });
  const p10 = disk.service.fields.find(field => field.key === "sku")?.options?.find(name => name.startsWith("P10 "));
  if (!p10) throw new Error("Missing P10 configuration.");
  Object.assign(disk.values, { sku: p10, replicas: "LRS", operations: "0" });
  const [machine, storage] = await quoteBatch({ currency, drafts: [vm, disk] });
  function single(result: typeof machine) {
    const { quote } = result;
    if (!quote || result.error || !["live", "cache"].includes(quote.source) ||
      quote.currency !== currency || quote.parts.length !== 1 || !positive(quote.parts[0].payg)) {
      throw new Error("The demo requires verified compute and disk charges.");
    }
    return quote;
  }
  return [single(machine), single(storage)] as const;
}

export async function demoPrices(): Promise<DemoPrices> {
  const mini = AI_MODELS.find(model => model.id === "gpt-5-mini")!;
  const names = [...Object.values(mini.meters), ...Object.values(mini.batch!)];
  if (names.length !== 6 || new Set(names).size !== 6) throw new Error("Check the demo token meters.");
  const [[machine, disk], ai, fabric, card, fx] = await Promise.all([
    applicationRates(), tokenPrices(aiRegion, currency, names), fabricRates(region), avdRetail(region), unitsPerUsd("CAD"),
  ]);
  // quoteBatch already spreads a reservation over its full term.
  const compute = machine.parts[0];
  if (!positive(compute.ri1) || ai.source === "stale" || ai.region !== aiRegion || ai.currency !== currency ||
    names.some(key => !positive(ai.rates[key])) || fabric.region !== region || missingFabricRates(fabric, pilot).length ||
    card.region !== region || ![card.rates.payg, card.rates.disk, card.rates.files, card.rates.savings, card.rates.reserved].every(positive) ||
    fx.source !== "live" || !positive(fx.unitsPerUsd) || !fx.fetchedAt) {
    throw new Error("Incomplete demo rate card.");
  }
  const oldest = Math.min(...[machine.fetchedAt, disk.fetchedAt, ai.fetchedAt, fabric.pricedAt, card.pricedAt, fx.fetchedAt].map(Date.parse));
  if (!Number.isFinite(oldest)) throw new Error("Missing demo price timestamp.");
  return {
    hourly: compute.payg / HOURS_PER_MONTH, reservedMonthly: compute.ri1, disk: disk.parts[0].payg,
    tokens: ai.rates, aiRegion, fabric, avd: card.rates, cadPerUsd: fx.unitsPerUsd,
    fetchedAt: new Date(oldest).toISOString(),
    source: card.cached || [machine, disk, ai, fabric].some(item => item.source === "cache") ? "cache" : "live",
  };
}
