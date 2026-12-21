import "server-only";

import ExcelJS from "exceljs";
import { regionLabel } from "../azure/regions";
import { decimalAdd } from "../estimates/money";
import type { ParsedEstimate, ParsedLine } from "../estimates/parser";
import { AI_MODELS, aiCost, annualAmount, batchBasis, batchMeter, deployment, MIN_CACHE_TOKENS, tokenRate, WORKLOAD_PRESETS } from "./cost";
import { quoteInput, quoteAmounts, type AiQuoteInput } from "./quote-input";
import { tokenPrices } from "./token-prices";

const SERVICE = "Azure OpenAI";

export function isAiQuote(lines: ParsedLine[]) {
  return lines.length > 0 && lines.every(line =>
    line.service === SERVICE && typeof line.originalSettings?.meridianAiQuote === "string");
}

/** Always called inside withLivePrices. Query only known Azure meters, never the quote name or input text. */
export async function priceAiQuote(input: AiQuoteInput, name: string) {
  const { workload: w, region, presetId, modelId, embeddingId, currency = "USD", discountPct = 0 } = input;
  const model = AI_MODELS.find(item => item.id === modelId)!;
  const embed = AI_MODELS.find(item => item.id === embeddingId)!;
  const preset = WORKLOAD_PRESETS.find(item => item.id === presetId)!;
  if (w.cachedPct && w.inputTokens < MIN_CACHE_TOKENS) return null;
  const tier = deployment(model, w);
  const parts = [
    { key: "input", label: "Input tokens", meter: model.meters.input, count: w.inputTokens * (100 - w.cachedPct) / 100 },
    { key: "cached", label: "Cached input", meter: model.meters.cached!, count: w.inputTokens * w.cachedPct / 100 },
    { key: "output", label: "Output tokens", meter: model.meters.output!, count: w.outputTokens },
    { key: "embedding", label: "Embeddings", meter: embed.meters.input, count: w.embeddingTokens },
  ] as const;
  const billed = parts.filter(part => part.count > 0);
  const meters = new Set(billed.map(part => part.meter));
  for (const part of billed) {
    const meter = batchMeter(model, part.key);
    if (w.batchPct && meter) meters.add(meter);
  }
  const prices = await tokenPrices(region, currency, [...meters]);
  const cost = aiCost(model, w, prices.rates, embed, discountPct);
  if (prices.source !== "live" || !cost.priced || !Number.isFinite(cost.monthly)) return null;
  const amounts = quoteAmounts(cost);
  const lines: ParsedLine[] = billed.map(({ key, label, meter, count }, i) => {
    const batch = key === "embedding" ? 0 : w.batchPct;
    const asyncMeter = batch ? batchMeter(model, key) : undefined;
    return {
      lineOrder: i + 1, service: SERVICE, sku: key === "embedding" ? embed.id : model.id, region,
      label: `${label} · ${count} tokens/request · ${w.requestsPerDay} requests/day × ${w.daysPerMonth} days`
        + (key === "embedding" ? "" : ` · ${w.cachedPct}% prompt cache · ${batch}% Batch`),
      quantity: String(count * cost.monthlyRequests), usage: "tokens/month", licensing: key === "embedding" ? "Global Standard" : tier, term: "PAYG",
      meterIds: [], rates: {
        meter, currency, standardPerMillion: prices.rates[meter], batchPct: batch, discountPct,
        retailPerMillion: tokenRate(model, key, prices.rates, meter, batch),
        ...(asyncMeter ? { batchMeter: asyncMeter, batchPerMillion: prices.rates[asyncMeter] } : {}),
      },
      monthlyCost: amounts[key], upfrontCost: "0",
      originalSettings: { meridianAiQuote: JSON.stringify(input), component: key },
    };
  });
  const monthlyTotal = decimalAdd(lines.map(line => line.monthlyCost!));
  const estimate: ParsedEstimate = {
    name, customer: "", project: "", tags: ["AI quote"], currency, currencyFlag: null,
    monthlyTotal, annualTotal: annualAmount(monthlyTotal), upfrontTotal: "0", createdUtc: prices.fetchedAt,
    priceLevel: "PAYG", scenario: `${model.label} · ${regionLabel(region)} · ${tier}`,
    costingUrl: null, urlError: null, supportPlan: "", agreement: "", summaryOnly: false, lines,
    assumptions: {
      Workload: preset.label, Model: model.label, Region: regionLabel(region), Deployment: tier,
      "Requests per day": String(w.requestsPerDay), "Days per month": String(w.daysPerMonth),
      "Input tokens per request": String(w.inputTokens), "Output tokens per request": String(w.outputTokens),
      "Prompt served from cache": w.cachedPct + "%", "Sent through Batch": w.batchPct + "%",
      "Batch assumption": batchBasis(model, w),
      "Embedding tokens per request": String(w.embeddingTokens), "Embedding model": w.embeddingTokens ? embed.label : "None",
      "Monthly requests": String(cost.monthlyRequests), Source: `Azure Retail Prices API · ${currency} · token charges only`,
      "MACC discount": discountPct + "%",
      "Discount basis": "Applies once to all token charges, including embeddings, after caching and Batch.",
    },
  };
  return { estimate, amounts, prices };
}

export async function matchAiQuote(lines: ParsedLine[], currency: string) {
  const hold = (reason: string) => lines.map(({ monthlyCost, upfrontCost }) => ({ matched: false as const, monthlyCost, upfrontCost, reason }));
  const invalid = "The saved AI workload could not be verified. Review it in AI costs.";
  if (!isAiQuote(lines)) return hold(invalid);
  const original = lines[0].originalSettings.meridianAiQuote;
  let input: AiQuoteInput | null;
  try { input = quoteInput(JSON.parse(original)); } catch { return hold(invalid); }
  if (!input || (input.currency ?? "USD") !== currency || lines.some(line => line.originalSettings.meridianAiQuote !== original || line.region !== input.region)) return hold(invalid);
  const quote = await priceAiQuote(input, "").catch(() => null);
  if (!quote) return hold("Current Azure token rates were unavailable. The saved quote was kept." +
    (input.workload.batchPct ? " Check Batch availability for this model and region." : ""));
  const fresh = quote.estimate.lines;
  if (fresh.length !== lines.length || lines.some((line, i) =>
    line.originalSettings.component !== fresh[i].originalSettings.component || line.sku !== fresh[i].sku ||
    line.quantity !== fresh[i].quantity || line.term !== fresh[i].term || Number(line.upfrontCost) !== 0)) return hold(invalid);
  return fresh.map(line => ({
    matched: true as const, monthlyCost: line.monthlyCost, upfrontCost: line.upfrontCost, rates: line.rates,
    discountPct: input.discountPct,
    licensing: line.licensing, deployment: quote.estimate.assumptions.Deployment,
    batchBasis: quote.estimate.assumptions["Batch assumption"],
    reason: `${line.sku} · ${currency} ${line.rates.retailPerMillion}/million tokens`
      + (line.rates.batchMeter ? ` · ${line.rates.batchPct}% Batch at ${line.rates.batchPerMillion}/million · Standard at ${line.rates.standardPerMillion ?? "unavailable"}/million` : "")
      + (input.discountPct ? " · Includes saved MACC discount" : ""),
  }));
}

export async function aiWorkbook({ estimate, amounts }: NonNullable<Awaited<ReturnType<typeof priceAiQuote>>>) {
  const { currency } = estimate;
  const book = new ExcelJS.Workbook();
  const quote = book.addWorksheet("AI quote", { views: [{ state: "frozen", ySplit: 5 }] });
  const inputs = book.addWorksheet("Workload");
  const band = (sheet: ExcelJS.Worksheet, cells: string[]) => {
    const row = sheet.addRow(cells);
    row.height = 24;
    row.eachCell(cell => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF123351" } };
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.alignment = { vertical: "middle" };
    });
  };
  [26, 35, 22, 19, 20, 21, 22, 22].forEach((width, i) => quote.getColumn(i + 1).width = width);
  quote.mergeCells("A1:H1");
  quote.getCell("A1").value = estimate.name;
  quote.getCell("A1").font = { bold: true, size: 16, color: { argb: "FF123351" } };
  quote.getRow(1).height = 28;
  quote.addRow(["Pricing date (UTC)", estimate.createdUtc]);
  quote.addRow(["Source", "Azure Retail Prices API", estimate.assumptions.Deployment, currency]);
  quote.addRow(["MACC discount", estimate.assumptions["MACC discount"], "Included in totals"]);
  band(quote, ["Service", "Model", "Charge", "Region", "Monthly tokens", `Weighted ${currency} / 1M`, `Monthly ${currency}`, `Annual ${currency}`]);
  for (const line of estimate.lines) {
    const monthly = line.monthlyCost!;
    quote.addRow([line.service, line.sku, line.label.split(" · ")[0], line.region, Number(line.quantity), line.rates.retailPerMillion, Number(monthly), Number(annualAmount(monthly))]);
  }
  const total = quote.addRow(["Total", "", "", "", "", "", Number(estimate.monthlyTotal), Number(estimate.annualTotal)]);
  total.font = { bold: true };
  quote.addRow(["Upfront", "", "", "", "", "", 0]);
  quote.addRow(["Monthly savings", "Prompt caching and Batch", "", "", "", "", Number(amounts.saved)]);
  if (amounts.discountAmount) {
    quote.addRow(["Before MACC discount", "After caching and Batch", "", "", "", "", Number(amounts.retailMonthly)]);
    quote.addRow(["Monthly savings", "MACC discount", "", "", "", "", Number(amounts.discountAmount)]);
  }
  quote.getColumn(5).numFmt = "#,##0";
  for (const n of [6, 7, 8]) quote.getColumn(n).numFmt = "#,##0.00########";
  inputs.getColumn(1).width = 34;
  inputs.getColumn(2).width = 96;
  band(inputs, ["Workload setting", "Value"]);
  for (const entry of Object.entries(estimate.assumptions)) inputs.addRow(entry);
  inputs.addRow(["Annual assumption", "12 months at the same usage and rates. Excludes provisioned throughput."]);
  inputs.addRow(["Pricing source", "https://prices.azure.com/api/retail/prices"]);
  inputs.getColumn(2).alignment = { wrapText: true };
  addTokenRates(book, estimate);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

/** Include the same audit trail on the original quote and its repriced versions. */
export function addTokenRates(book: ExcelJS.Workbook, estimate: ParsedEstimate) {
  const { currency } = estimate;
  const rates = book.addWorksheet("Token rates");
  const row = rates.addRow(["Charge", "Standard meter", `Standard ${currency} / 1M`, "Batch meter", `Batch ${currency} / 1M`, "Batch share", `Weighted ${currency} / 1M`]);
  row.height = 23;
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF123351" } };
  [22, 45, 24, 48, 24, 16, 25].forEach((width, i) => { rates.getColumn(i + 1).width = width; });
  for (const line of estimate.lines) {
    const r = line.rates;
    rates.addRow([line.label.split(" · ")[0], r.meter, r.standardPerMillion, r.batchMeter, r.batchPerMillion,
      Number(r.batchPct) / 100, r.retailPerMillion]);
  }
  for (const n of [3, 5, 7]) rates.getColumn(n).numFmt = "#,##0.00########";
  rates.getColumn(6).numFmt = "0%";
}
