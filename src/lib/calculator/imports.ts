import type { ParsedEstimate, ParsedLine } from "../estimates/parser";
import { PLAN_SHORT, type PlanOption } from "../commitment-plan";
import { CURRENCIES, type CurrencyCode } from "../pricing/types";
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

// Calculator exports often put the SKU, OS and runtime in Description alone.
// Ignore only explicit purchase option text when aligning the same workload.
const paygText = /\b(?:pay[ -]as[ -]you[ -]go|payg)\b/gi;
const commitmentText = /\b(?:[13][ -]?(?:years?|yrs?|y)[ -]+)?(?:reserved instances?|reservations?|reserved|savings? plans?|ri)\b(?:[ -]+[13][ -]?(?:years?|yrs?|y)\b)?/gi;

function description(row: ParsedLine) {
  const name = customName(row);
  const label = row.label.trim();
  if (name && label === name) return "";
  return name && label.startsWith(name + " — ") ? label.slice(name.length + 3) : label;
}

function identity(row: ParsedLine) {
  const configuration = description(row).replace(paygText, "").replace(commitmentText, "")
    .replace(/\(\s*\)/g, "").replace(/[,;\s]+/g, " ");
  return JSON.stringify([row.service, customName(row), row.region, row.sku, row.licensing, row.usage, configuration,
    row.quantity == null ? "" : String(Number(row.quantity))].map((v) => v.trim().toLowerCase()));
}

function conflictsWithTerm(row: ParsedLine, model: PlanOption) {
  const terms: string[] = description(row).match(commitmentText) ?? [];
  if (row.term.trim()) terms.push(row.term.trim());
  return terms.some((term) => {
    const years = /\b([13])[ -]?(?:years?|yrs?|y)\b/i.exec(term)?.[1];
    const kind = /\bsavings? plans?\b/i.test(term) ? "sp" :
      /\b(?:reservations?|reserved|ri)\b/i.test(term) ? "ri" : undefined;
    return (years && !model.endsWith(years)) || (kind && !model.startsWith(kind));
  });
}

function validAmount(amount: string | null) {
  return amount != null && /^\d+(?:\.\d+)?$/.test(amount) && Number(amount) <= Number.MAX_SAFE_INTEGER;
}

function explicitlyPayg(row: ParsedLine) {
  const text = row.term + " " + description(row);
  return !!text.match(paygText) && !text.match(commitmentText);
}

/** Align against the baseline by identity, never by position or price. Keep ambiguous rows out of comparisons. */
export function prepareBook(model: PlanOption, input: SourceBook, base?: SourceBook): SourceBook | string {
  if (!input.lines.length) return "Choose an itemized calculator export.";
  if (!CURRENCIES.includes(input.currency as CurrencyCode)) return "Select a supported workbook currency.";
  if ([input.monthlyTotal, input.upfrontTotal].some((amount) => amount != null && !validAmount(amount))) {
    return "Check the monthly and upfront totals in the original export.";
  }
  if (input.lines.some((row) => !row.service.trim() || !validAmount(row.monthlyCost) ||
    (row.upfrontCost != null && !validAmount(row.upfrontCost)))) {
    return "Each service needs a valid monthly cost and a nonnegative upfront amount if present. Check the original export.";
  }
  if (input.lines.some((row) => row.quantity != null && !validAmount(row.quantity))) {
    return "Each exported quantity must be a nonnegative number.";
  }
  if (input.lines.some((row) => conflictsWithTerm(row, model))) {
    return `A purchase option in this workbook conflicts with ${PLAN_SHORT[model]}. Check the commitment type and term.`;
  }
  const upfront = input.lines.reduce((total, row) => total + Number(row.upfrontCost), 0);
  if (input.upfrontTotal != null && Math.abs(Number(input.upfrontTotal) - upfront) > (input.lines.length + 1) * 0.005) {
    return "The upfront total differs from the itemized charges. Export the upfront cost for each service.";
  }
  if (model === "payg") {
    if (input.lines.some((line) => Number(line.upfrontCost) > 0)) return "Use a PAYG baseline without upfront charges. Add prepaid commitments under their own term.";
    return input;
  }
  if (!base) return "Add the PAYG export first.";
  if (input.lines.every(explicitlyPayg)) {
    return "All services are labeled PAYG. Export a workbook with the selected commitment.";
  }
  if (input.lines.some((row) => explicitlyPayg(row) && Number(row.upfrontCost) > 0)) {
    return "A PAYG line includes an upfront charge. Check the purchase option in the source workbook.";
  }
  if (base.currency !== input.currency) return "Use the same currency as the PAYG export.";
  if (base.lines.length !== input.lines.length) return "The number of services differs from PAYG. Export the same workload for each option.";
  const matches = new Map(input.lines.map((row) => [identity(row), row]));
  if (matches.size !== input.lines.length || new Set(base.lines.map(identity)).size !== base.lines.length) {
    return "Some services are indistinguishable. Give them unique custom names in Azure Pricing Calculator and re-export each option.";
  }
  const lines: ParsedLine[] = [];
  for (const line of base.lines) {
    const match = matches.get(identity(line));
    if (!match) return `No exact match for ${customName(line) || line.service}. Check names, descriptions, regions, SKUs, quantities, usage and licensing.`;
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
    if (!alt) continue;
    part[fields[model]] = (Number(alt.monthlyCost) + Number(alt.upfrontCost) / (model.endsWith("-3") ? 36 : 12)) * copies;
    if (explicitlyPayg(alt)) (part.exportedPayg ??= []).push(model);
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
