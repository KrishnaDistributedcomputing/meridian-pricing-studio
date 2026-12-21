import "server-only";
import { queryPrices } from "../azure/client";
import { resolveRegionQuery } from "../azure/service-match";
import { newDraft, SERVICES, validateDraft, type Draft } from "../calculator-builder";
import { poolUsage } from "../calculator/comparison";
import { quoteBatch } from "../calculator/quote";
import { RateError, type QuoteState } from "../calculator/types";
import { CURRENCIES, type CurrencyCode } from "../pricing/types";
import catalog from "../vm/azure-vm-skus.json";
import type { ParsedLine } from "./parser";

type Match = Pick<ParsedLine, "monthlyCost" | "upfrontCost"> & { matched: boolean; reason: string };
type Rate = "payg" | "spot" | "ri1" | "ri3" | "sp1" | "sp3";
type Candidate = { draft: Draft; meterId?: string; rate: Rate; prepaid: boolean; basis: string };

const normalizeSku = (s: string) => s.toLowerCase().replace(/^standard[ _]/, "").replace(/[ _]/g, "");
// Restrict retail requests to catalog identifiers. Never send an imported description or workload name.
const sizes = new Map(catalog.skus.map((sku) => [normalizeSku(sku), sku]));
const payg = /\b(?:pay[ -]as[ -]you[ -]go|payg|on[ -]demand|consumption)\b/i;

function keep(line: ParsedLine, reason: string): Match {
  return { matched: false, reason, monthlyCost: line.monthlyCost, upfrontCost: line.upfrontCost };
}

function unique<T>(values: T[]): T | undefined {
  const distinct = new Set(values);
  return distinct.size === 1 ? values[0] : undefined;
}

function columns(line: ParsedLine) {
  const entries = Object.entries(line.originalSettings ?? {});
  return (key: RegExp) => unique(entries.filter(([name]) => key.test(name.toLowerCase().replace(/[^a-z]/g, "")))
    .map(([, value]) => String(value).trim()).filter(Boolean)) ?? "";
}

function settings(line: ParsedLine) {
  const read = columns(line);
  const name = read(/^(customname|itemname|displayname|name)$/);
  const label = name && line.label.startsWith(name + " — ") ? line.label.slice(name.length + 3) : name === line.label ? "" : line.label;
  const hours = read(/^(hours|hourspermonth|monthlyhours)$/);
  const runtime = /^\d+(?:\.\d+)?$/.test(hours) ? hours + " hours" : hours;
  return [label, runtime, line.usage, line.licensing, line.term, read(/^(os|operatingsystem)$/), read(/^(billingfrequency|payment)$/),
    read(/^(redundancy|replication)$/), read(/^(purchaseoption|pricingmodel)$/)].join(" ").trim();
}

function purchase(line: ParsedLine, config: string, priceLevel: string): Rate | undefined {
  const reservation = /\b(?:reservation|reserved|ri)\b/i.test(config);
  const savings = /\b(?:savings? plan|sp)\b/i.test(config);
  const spot = /\bspot\b/i.test(config);
  const demand = payg.test(config);
  if ([reservation, savings, spot, demand].filter(Boolean).length > 1) return;
  if (reservation || savings) {
    const years = unique([...config.matchAll(/\b(\d+)[ -]?(?:years?|yrs?|y)\b|\b(?:ri|sp)[ -](\d+)\b/gi)].map((m) => m[1] || m[2]));
    if (years === "1" || years === "3") return reservation ? `ri${years}` : `sp${years}`;
    return;
  }
  if (/\b\d+[ -]?(?:years?|yrs?|y)\b|\b(?:commitment|prepaid|low priority|reserved|ri\d|sp\d)\b/i.test(config)) return;
  if (spot) return "spot";
  if (demand || (!line.term.trim() && /^(?:pay[ -]as[ -]you[ -]go|payg)$/i.test(priceLevel.trim()))) return "payg";
}

// Itemized exports can carry exact meter columns beyond the standard calculator headings.
// Only the meter GUID is sent to Azure. The calculator checks all other fields locally.
function exactMeter(line: ParsedLine, region: string, ids: unknown[]): Candidate | string {
  const read = columns(line);
  const meterId = unique(ids.map((id) => String(id).toLowerCase()));
  const product = read(/^(?:productname|product)$/);
  const meter = read(/^(?:metername|meter)$/);
  const unit = read(/^(?:billingunit|unitofmeasure)$/);
  const perResource = read(/^(?:usageperresource|unitsperresourcemonth)$/);
  const usage = perResource || (Number(line.quantity) === 1 ? line.usage.trim() : "");
  if (!meterId || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(meterId) || !line.service.trim() || !line.sku.trim() ||
    !product || !meter || !unit || !line.quantity || !/^\d+(?:\.\d+)?$/.test(usage) || (perResource && line.usage && line.usage !== perResource)) {
    return "Include one meter ID, service, product, meter name, SKU, billing unit, quantity and usage per resource.";
  }
  const draft = newDraft(SERVICES.find((service) => service.id === "catalog")!, region);
  draft.role = draft.service.name;
  draft.quantity = line.quantity;
  Object.assign(draft.values, { service: line.service.trim(), sku: line.sku.trim(), product, meter, unit, usage });
  return validateDraft(draft) ?? { draft, meterId, rate: "payg", prepaid: false, basis: `${line.quantity} × ${usage} units of ${unit} · PAYG` };
}

function candidate(line: ParsedLine, priceLevel: string): Candidate | string {
  const name = line.service.trim().toLowerCase().replace(/^azure /, "");
  const config = settings(line);
  const kind = /^(?:virtual machines?|vms?)$/.test(name) ? "vm" :
    /^app service(?: plan)?$/.test(name) ? "app" :
    /^(?:managed disks?|storage - managed disks?)$/.test(name) || (name === "storage" && /\bmanaged disks?\b/i.test(config)) ? "disk" :
    /^(?:blob storage|block blobs?)$/.test(name) || (name === "storage" && /\bblock blobs?\b/i.test(config)) ? "blob" : null;
  const ids = [...(line.meterIds ?? []), ...Object.entries(line.originalSettings ?? {})
    .filter(([key, value]) => key.toLowerCase().replace(/[^a-z]/g, "") === "meterid" && value).map(([, value]) => String(value).trim())];
  if (!kind && !ids.length) return "No supported retail mapping for this service. Keep the saved amount or upload updated pricing.";
  const region = resolveRegionQuery(line.region);
  if (!region || (!ids.length && region === "global")) return "Specify the Azure region for this service.";
  if (!line.monthlyCost || !/^\d+(?:\.\d+)?$/.test(line.monthlyCost) ||
      (line.upfrontCost != null && !/^\d+(?:\.\d+)?$/.test(line.upfrontCost))) return "Missing or adjusted charge. Check the source export.";
  if (config.length > 2000 || /\b(?:discount|negotiated|credit|promo|dev[ /-]?test|byol|byo|rhel|red hat|suse|sles|ubuntu pro|sql|oracle|sap|marketplace|extended security|confidential computing)\b/i.test(config)) {
    return "Special licensing or bundled charges need a new export.";
  }
  const rate = purchase(line, config, priceLevel);
  if (!rate) return "Specify one purchase option and its term in the export.";
  const prepaid = Number(line.upfrontCost) > 0;
  if (rate === "payg" || rate === "spot") {
    if (prepaid || /\bup[ -]?front\b/i.test(config)) return "An upfront charge cannot be matched to this purchase option.";
  } else if (line.upfrontCost == null || (prepaid && /\bmonthly\b/i.test(line.term)) || (!prepaid && /\bup[ -]?front\b/i.test(config))) {
    return "Confirm the commitment payment frequency and include the upfront amount, even if zero.";
  }

  if (ids.length) return rate === "payg" ? exactMeter(line, region, ids) : "Exact meter rows require a PAYG rate.";
  const draft = newDraft(SERVICES.find((service) => service.id === kind)!, region);
  const values = draft.values;
  const counts = line.quantity == null ? [] : [Number(line.quantity)];
  let detail: string;
  if (kind === "vm" || kind === "app") {
    // Hours are per machine / worker. Never assume a full month or discard a bundled disk or transfer.
    const text = config.replace(/(?<![.,-])\b0(?:\.0+)? (?:managed disks?(?:\s*[-–]\s*[PES]\d+)?|GB (?:of )?(?:outbound )?data transfer)\b/gi, "");
    if (/\b(?:disks?|storage|bandwidth|transfer|egress|outbound|backup|recovery|certificates?|domains?|dedicated host|per (?:day|week)|daily|weekly|total hours|hours? total)\b|(?:hrs?|hours?)\s*\/\s*(?:day|week)\b/i.test(text)) {
      return "Separate compute from additional charges and specify monthly hours per instance.";
    }
    const hours = unique([...text.matchAll(/(?<![.,-])\b(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b/gi)].map((m) => Number(m[1])));
    if (!hours || hours > 744 || !Number.isInteger(hours)) return "Include monthly hours per instance in the export.";
    if (rate.startsWith("sp") && hours !== 730) return "A partial-month savings plan requires a confirmed commitment amount.";
    values.hours = String(hours);
    const windows = /\bWindows\b/i.test(config);
    const linux = /\b(?:Linux|Ubuntu|Debian)\b/i.test(config);
    if (windows === linux) return "Specify a single operating system, Linux or Windows.";
    const hybrid = /\b(?:ahb|hybrid benefit)\b/i.test(config);
    if (hybrid && (kind !== "vm" || !windows || /\b(?:no|without|disabled|false|license included|not applied)\b/i.test(config))) {
      return "Confirm the Azure Hybrid Benefit selection in the export.";
    }
    values.os = windows ? (kind === "vm" ? "Windows Server" : "Windows") : "Linux";
    if (kind === "vm") values.license = hybrid ? "Azure Hybrid Benefit" : "License included";
    const skuText = kind === "vm" ? /\b(?:Standard[ _])?[a-z]{1,4}\d{1,4}(?:-\d+)?[a-z]*(?:[ _](?:A10|T4|A100|H100))?(?:[ _]?v\d+)?\b/gi :
      /\b(?:P[1-3]\s?v3|[BS][1-3])\b/gi;
    const matches = [...text.matchAll(skuText)];
    if (matches.length > 1) return "Include just one size per service line.";
    const sku = unique([line.sku, ...matches.map((m) => m[0])].filter(Boolean).map(normalizeSku));
    if (!sku || (kind === "vm" && !sizes.has(sku))) return "Specify one recognized Azure size or SKU.";
    values.sku = kind === "vm" ? sizes.get(sku)! : sku.replace(/^./, (s) => s.toUpperCase());
    if (matches.length) {
      const count = text.slice(0, matches[0].index).match(/(?:^|\s)(\d+)\s*(?:[×x]\s*)?$/i);
      if (count) counts.push(Number(count[1]));
    }
    for (const m of text.matchAll(/(?<![.,-])\b(\d+)\s+(?:instances?|virtual machines?|vms?|workers?)\b/gi)) counts.push(Number(m[1]));
    detail = `${values.sku} · ${values.os}${hybrid ? " with AHB" : ""} · ${hours} h`;
  } else {
    const text = `${line.sku.replace(/^Standard_/i, "")} ${config}`;
    const redundancy = unique(text.toUpperCase().match(/\b(?:RA-?GRS|GRS|ZRS|LRS)\b/g) ?? []);
    if (!redundancy || /\b(?:snapshots?|operations?|transactions?|reads?|writes?|retrieval|bursting|transfer|backup|IOPS|premium v2|ultra)\b/i.test(config)) {
      return "Include redundancy and separate capacity from operations and extra charges.";
    }
    if (kind === "disk") {
      const size = unique(text.toUpperCase().match(/\b[PES]\d+\b/g) ?? []);
      const disk = draft.service.fields.find((f) => f.key === "sku")?.options?.find((entry) => entry.startsWith(size + " "));
      if (!disk || /\b(?:hours?|days?|premium SSD v2)\b/i.test(config) || (line.usage.trim() && !/^1\s*month$/i.test(line.usage.trim()))) return "Specify one full-month managed disk SKU.";
      for (const m of config.matchAll(/(?<![.,-])\b(\d+)\s+(?:[×x]\s*)?(?:[PES]\d+|(?:managed )?disks?)\b/gi)) counts.push(Number(m[1]));
      values.sku = disk;
      values.replicas = redundancy;
      detail = `${size} ${redundancy}`;
    } else {
      const tier = unique(text.toLowerCase().match(/\b(?:hot|cool|cold|archive)\b/g) ?? []);
      const gb = unique([...config.matchAll(/(?<![.,-])\b(\d+)\s*GB\b/gi)].map((m) => Number(m[1])));
      if (!tier || !gb || /\b(?:premium|append|page|ADLS|hierarchical|daily|per day|total|TB|GiB|GZRS)\b|GB\s*\/\s*(?:day|week)\b/i.test(text)) {
        return "Specify standard block blob tier and GB stored per account for one month.";
      }
      Object.assign(values, { sku: "Standard_" + redundancy.replace("-", ""), tier: tier[0].toUpperCase() + tier.slice(1), capacity: String(gb) });
      detail = `${tier} ${redundancy} · ${gb} GB`;
    }
  }
  const count = unique(counts);
  if (!count) return "Specify one positive quantity for this service.";
  draft.quantity = String(count);
  const error = validateDraft(draft);
  if (error) return error;
  const model = { payg: "PAYG", spot: "Spot", ri1: "1-year RI", ri3: "3-year RI", sp1: "1-year savings plan", sp3: "3-year savings plan" }[rate];
  return { draft, rate, prepaid, basis: `${count} × ${detail} · ${model}${prepaid ? " upfront" : ""}` };
}

function apply(line: ParsedLine, entry: Candidate, state: QuoteState): Match {
  const { rate, prepaid, basis } = entry;
  const quote = state.quote;
  if (!quote || quote.source !== "live") return keep(line, state.error || "A current Azure rate was unavailable. Try again later.");
  let monthly = 0;
  let upfront = 0;
  for (const [index, part] of quote.parts.entries()) {
    // The primary charge must have the selected term. Windows licensing remains hourly on reservations.
    const key = index > 0 && !part.flexible && rate !== "spot" ? "payg" : rate;
    const amount = part[key];
    if (amount == null || !Number.isFinite(amount) || amount < 0) return keep(line, "Azure did not return the requested purchase option.");
    if (prepaid && key !== "payg") upfront += amount * (rate.endsWith("3") ? 36 : 12);
    else monthly += amount;
  }
  // An unexplained monthly amount alongside a prepaid item may be bundled software or support.
  if (prepaid && monthly === 0 && Number(line.monthlyCost) > 0) return keep(line, "Separate monthly charges from the prepaid commitment.");
  if (monthly > Number.MAX_SAFE_INTEGER / 100 || upfront > Number.MAX_SAFE_INTEGER / 100) return keep(line, "Check the amount and quantity in the export.");
  // Compare at the source precision where available. Never turn a small verified charge into a free item.
  const money = (n: number, before: string | null) => {
    const digits = n > 0 && n < 0.01 ? 10 : Math.min(10, Math.max(2, before?.split(".")[1]?.length ?? 0));
    return (n + Number.EPSILON * n).toFixed(digits);
  };
  return { matched: true, reason: basis, monthlyCost: money(monthly, line.monthlyCost), upfrontCost: prepaid ? money(upfront, line.upfrontCost) : line.upfrontCost };
}

/** Reconstruct only explicit retail inputs. Never infer a SKU, quantity, discount or runtime from old costs. */
export async function matchRetailLines(lines: ParsedLine[], currency: string, priceLevel = ""): Promise<Match[]> {
  if (!CURRENCIES.includes(currency as CurrencyCode)) return lines.map((line) => keep(line, "Choose a supported currency in the source estimate."));
  const results: Match[] = [];
  const candidates: { index: number; data: Candidate }[] = [];
  lines.forEach((line, index) => {
    const data = candidate(line, priceLevel);
    if (typeof data === "string") results[index] = keep(line, data);
    else candidates.push({ index, data });
  });
  const pending = new Map<string, ReturnType<typeof queryPrices>>();
  const lookup = (filter: string) => {
    const existing = pending.get(filter);
    if (existing) return existing;
    if (pending.size >= 60) throw new RateError("The 60 unique rate lookups for this review have been used. Split the export into smaller estimates.");
    const response = queryPrices({ filter, currency, maxPages: 3 });
    pending.set(filter, response);
    return response;
  };
  const states: QuoteState[] = [];
  for (let i = 0; i < candidates.length; i += 10) {
    const batch = candidates.slice(i, i + 10);
    const priced = await Promise.all(batch.map(async ({ data }) => {
      const [state] = await quoteBatch({ drafts: [data.draft], currency: currency as CurrencyCode }, async ({ filter }) => {
        if (!filter) throw new RateError("A precise retail filter is required.");
        if (!data.meterId) return lookup(filter);
        const result = await lookup(`meterId eq '${data.meterId}'`);
        return { ...result, items: result.items.filter((row) => row.meterId?.toLowerCase() === data.meterId) };
      });
      return state;
    }));
    states.push(...priced);
  }
  // Match the calculator's per-meter allowances across the entire estimate,
  // including lines separated by a batch boundary or an unsupported row.
  poolUsage(states).forEach((state, i) => {
    const { index, data } = candidates[i];
    results[index] = apply(lines[index], data, state);
  });
  return results;
}
