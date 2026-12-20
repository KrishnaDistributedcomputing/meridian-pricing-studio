import type { ParsedEstimate } from "../estimates/parser";
import type { PlanOption } from "../commitment-plan";
import { CURRENCIES, type CurrencyCode } from "../pricing/types";
import type { ParsedLine } from "../estimates/parser";
import { PLAN_SHORT } from "../commitment-plan";
import type { CalculatorLine, Draft, Service } from "../calculator-builder";
import { MODELS } from "./comparison";
import type { QuoteState, RatePart } from "./types";


export type SourceBook = Pick<ParsedEstimate, "name" | "currency" | "monthlyTotal" | "upfrontTotal" | "createdUtc" | "lines" | "agreement"> & { fileName: string };
export type Books = Partial<Record<PlanOption, SourceBook>>;


function customName(row: ParsedLine) {
  const entry = Object.entries(row.originalSettings ?? {}).find(([key]) =>
    /^(customname|itemname|displayname|name)$/.test(key.toLowerCase().replace(/[^a-z]/g, "")));
  return entry?.[1]?.trim() ?? "";
}

function identity(row: ParsedLine) {
  return JSON.stringify([row.service, customName(row), row.region, row.sku, row.licensing, row.usage,
    row.quantity == null ? "" : String(Number(row.quantity))].map((v) => v.trim().toLowerCase()));
}

function validAmount(amount: string | null) {
  return amount != null && amount.trim() !== "" && Number.isFinite(Number(amount)) && Number(amount) >= 0;
}

/** Align against the baseline by identity, never by position or price. Keep ambiguous rows out of comparisons. */
export function prepareBook(model: PlanOption, input: SourceBook, base?: SourceBook): SourceBook | string {
  if (!input.lines.length) return "Choose an itemized calculator export.";
  if (!CURRENCIES.includes(input.currency as CurrencyCode)) return "Select a supported workbook currency.";
  if (input.lines.some((row) => !row.service || !validAmount(row.monthlyCost) ||
    (row.upfrontCost != null && !validAmount(row.upfrontCost)))) {
    return "Each service needs a valid monthly cost and a nonnegative upfront amount if present. Check the original export.";
  }
  if (model === "payg") {
    if (input.lines.some((line) => Number(line.upfrontCost) > 0)) return "Use a PAYG baseline without upfront charges. Add prepaid commitments under their own term.";
    return input;
  }
  if (!base) return "Add the PAYG export first.";
  if (base.currency !== input.currency) return "Use the same currency as the PAYG export.";
  if (base.lines.length !== input.lines.length) return "The number of services differs from PAYG. Export the same workload for each option.";
  const matches = new Map(input.lines.map((row) => [identity(row), row]));
  if (matches.size !== input.lines.length || new Set(base.lines.map(identity)).size !== base.lines.length) {
    return "Some services are indistinguishable. Give them unique custom names in Azure Pricing Calculator and re-export each option.";
  }
  const lines: ParsedLine[] = [];
  for (const line of base.lines) {
    const match = matches.get(identity(line));
    if (!match) return `No exact match for ${customName(line) || line.service}. Check names, regions, SKUs, quantities, usage and licensing.`;
    lines.push(match);
  }
  return { ...input, lines };
}

export function sourceServices(book: SourceBook): Service[] {
  return book.lines.map((line, index) => ({
    id: String(index), name: customName(line) || line.label.split(" — ")[0].slice(0, 70) || line.service,
    description: [line.service, line.region, line.sku, line.label].filter(Boolean).join(" · "),
    units: "Copies of this configuration", fields: [],
  }));
}

export function sourceIcon(service: Service) {
  if (service.fields.length) return service.id;
  const product = service.description.split(" · ")[0];
  if (/virtual machine/i.test(product)) return "vm";
  if (/sql|database/i.test(product)) return "sql";
  if (/disk/i.test(product)) return "disk";
  if (/storage|blob/i.test(product)) return "blob";
  if (/kubernetes/i.test(product)) return "aks";
  if (/bandwidth|network/i.test(product)) return "network";
  if (/monitor|analytics/i.test(product)) return "monitor";
  if (/app service/i.test(product)) return "app";
  return "catalog";
}

const fields = { "ri-1": "ri1", "ri-3": "ri3", "sp-1": "sp1", "sp-3": "sp3" } as const;

export function importedPrice(books: Books, draft: Draft): QuoteState {
  const base = books.payg!;
  const index = Number(draft.service.id);
  const copies = Number(draft.quantity);
  const row = base.lines[index];
  const part: RatePart = { label: row.service, flexible: true, payg: Number(row.monthlyCost) * copies };
  for (const model of MODELS) {
    if (model === "payg") continue;
    const alt = books[model]?.lines[index];
    if (alt) part[fields[model]] = (Number(alt.monthlyCost) + Number(alt.upfrontCost) / (model.endsWith("-3") ? 36 : 12)) * copies;
  }
  return { quote: { currency: base.currency!, source: "workbook", fetchedAt: base.createdUtc || "", parts: [part] } };
}

export function importedLine(books: Books, draft: Draft): CalculatorLine {
  const index = Number(draft.service.id);
  const row = books.payg!.lines[index];
  const settings: CalculatorLine["settings"] = [{ label: "Quantity unit", value: draft.service.units }];
  for (const [label, value] of [["Exported quantity", row.quantity], ["Configuration", row.label], ["Usage", row.usage],
    ["Licensing", row.licensing], ["Term", row.term]]) {
    if (label && value) settings.push({ label, value });
  }
  for (const model of MODELS) {
    const book = books[model];
    if (!book) continue;
    const line = book.lines[index];
    const label = PLAN_SHORT[model];
    settings.push({ label: `${label} source`, value: `${book.fileName} · line ${line.lineOrder}` },
      { label: `${label} monthly / copy`, value: Number(line.monthlyCost) });
    if (line.upfrontCost != null) settings.push({ label: `${label} upfront / copy`, value: Number(line.upfrontCost) });
  }
  return { service: row.service, role: draft.role.trim(), region: row.region || "See configuration", quantity: Number(draft.quantity),
    sku: row.sku || row.service, settings, notes: draft.notes.trim() };
}
