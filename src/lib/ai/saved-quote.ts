import "server-only";

import ExcelJS from "exceljs";
import { regionLabel } from "../azure/regions";
import { decimalAdd } from "../estimates/money";
import type { ParsedEstimate, ParsedLine } from "../estimates/parser";
import { AI_MODELS, aiCost, BATCH_DISCOUNT, WORKLOAD_PRESETS } from "./cost";
import { quoteInput, quoteAmounts, type AiQuoteInput } from "./quote-input";
import { tokenPrices } from "./token-prices";

const SERVICE = "Azure OpenAI";
const DEPLOYMENT = "Global Standard";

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
  const parts = [
    { key: "input", label: "Input tokens", meter: model.meters.input, count: w.inputTokens * (100 - w.cachedPct) / 100 },
    { key: "cached", label: "Cached input", meter: model.meters.cached!, count: w.inputTokens * w.cachedPct / 100 },
    { key: "output", label: "Output tokens", meter: model.meters.output!, count: w.outputTokens },
    { key: "embedding", label: "Embeddings", meter: embed.meters.input, count: w.embeddingTokens },
  ] as const;
  const billed = parts.filter(part => part.count > 0);
  const prices = await tokenPrices(region, currency, billed.map(part => part.meter));
  const cost = aiCost(model, w, prices.rates, embed, discountPct);
  if (prices.source !== "live" || !cost.priced || !Number.isFinite(cost.monthly)) return null;
  const amounts = quoteAmounts(cost);
  const lines: ParsedLine[] = billed.map(({ key, label, meter, count }, i) => {
    const batch = key === "embedding" ? 0 : w.batchPct;
    return {
      lineOrder: i + 1, service: SERVICE, sku: key === "embedding" ? embed.id : model.id, region,
      label: `${label} · ${count} tokens/request · ${w.requestsPerDay} requests/day × ${w.daysPerMonth} days`
        + (key === "embedding" ? "" : ` · ${w.cachedPct}% prompt cache · ${batch}% Batch`),
      quantity: String(count * cost.monthlyRequests), usage: "tokens/month", licensing: DEPLOYMENT, term: "PAYG",
      meterIds: [], rates: { meter, currency, retailPerMillion: prices.rates[meter], batchPct: batch, batchDiscount: BATCH_DISCOUNT, discountPct },
      monthlyCost: amounts[key], upfrontCost: "0",
      originalSettings: { meridianAiQuote: JSON.stringify(input), component: key },
    };
  });
  const monthlyTotal = decimalAdd(lines.map(line => line.monthlyCost!));
  const estimate: ParsedEstimate = {
    name, customer: "", project: "", tags: ["AI quote"], currency, currencyFlag: null,
    monthlyTotal, annualTotal: decimalAdd(Array(12).fill(monthlyTotal)), upfrontTotal: "0", createdUtc: prices.fetchedAt,
    priceLevel: "PAYG", scenario: `${model.label} · ${regionLabel(region)} · ${DEPLOYMENT}`,
    costingUrl: null, urlError: null, supportPlan: "", agreement: "", summaryOnly: false, lines,
    assumptions: {
      Workload: preset.label, Model: model.label, Region: regionLabel(region), Deployment: DEPLOYMENT,
      "Requests per day": String(w.requestsPerDay), "Days per month": String(w.daysPerMonth),
      "Input tokens per request": String(w.inputTokens), "Output tokens per request": String(w.outputTokens),
      "Prompt served from cache": w.cachedPct + "%", "Sent through Batch": w.batchPct + "%",
      "Batch assumption": `${BATCH_DISCOUNT * 100}% off the selected share of chat tokens. Embeddings priced separately.`,
      "Embedding tokens per request": String(w.embeddingTokens), "Embedding model": w.embeddingTokens ? embed.label : "None",
      "Monthly requests": String(cost.monthlyRequests), Source: `Azure Retail Prices API · ${currency} · token charges only`,
      "MACC discount": discountPct + "%",
      "Discount basis": "Applies once to all token charges, including embeddings, after caching and Batch.",
    },
  };
  return { estimate, amounts, prices };
}

export async function matchAiQuote(lines: ParsedLine[], currency: string) {
  const hold = (reason: string) => lines.map(({ monthlyCost, upfrontCost }) => ({ matched: false, monthlyCost, upfrontCost, reason }));
  const invalid = "The saved AI workload could not be verified. Review it in AI costs.";
  if (!isAiQuote(lines)) return hold(invalid);
  const original = lines[0].originalSettings.meridianAiQuote;
  let input: AiQuoteInput | null;
  try { input = quoteInput(JSON.parse(original)); } catch { return hold(invalid); }
  if (!input || (input.currency ?? "USD") !== currency || lines.some(line => line.originalSettings.meridianAiQuote !== original || line.region !== input.region)) return hold(invalid);
  const quote = await priceAiQuote(input, "").catch(() => null);
  if (!quote) return hold("Current Azure token rates were unavailable. The saved quote was kept.");
  const fresh = quote.estimate.lines;
  if (fresh.length !== lines.length || lines.some((line, i) =>
    line.originalSettings.component !== fresh[i].originalSettings.component || line.sku !== fresh[i].sku ||
    line.quantity !== fresh[i].quantity || line.term !== fresh[i].term || Number(line.upfrontCost) !== 0)) return hold(invalid);
  return fresh.map(line => ({
    matched: true, monthlyCost: line.monthlyCost, upfrontCost: line.upfrontCost, rates: line.rates,
    discountPct: input.discountPct,
    reason: `${line.sku} · ${currency} ${line.rates.retailPerMillion}/million tokens · ${line.rates.batchPct}% Batch`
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
  quote.addRow(["Source", "Azure Retail Prices API", "Global Standard", currency]);
  quote.addRow(["MACC discount", estimate.assumptions["MACC discount"], "Included in totals"]);
  band(quote, ["Service", "Model", "Charge", "Region", "Monthly tokens", `Retail ${currency} / 1M`, `Monthly ${currency}`, `Annual ${currency}`]);
  for (const line of estimate.lines) {
    const monthly = Number(line.monthlyCost);
    quote.addRow([line.service, line.sku, line.label.split(" · ")[0], line.region, Number(line.quantity), line.rates.retailPerMillion, monthly, monthly * 12]);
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
  for (const line of estimate.lines) inputs.addRow([line.label.split(" · ")[0] + " meter", line.rates.meter]);
  return new Uint8Array(await book.xlsx.writeBuffer());
}
