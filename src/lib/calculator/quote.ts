import "server-only";
import { queryPrices, retailFailureMessage, type RetailItem } from "../azure/client";
import { escapeOData } from "../azure/url";
import { activeFields, newDraft, SERVICES, validateDraft, type Draft } from "../calculator-builder";
import { CURRENCIES, type CurrencyCode } from "../pricing/types";
import { computeRates } from "./compute";
import { usageRates } from "./usage";
import { RateError, type Lookup, type Quote, type QuoteState } from "./types";

function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new RateError("Invalid service settings.");
  return input as Record<string, unknown>;
}

function field(value: unknown) {
  if (typeof value !== "string" || value.length > 180 || /[\u0000-\u001f]/.test(value)) throw new RateError("Invalid setting.");
  return value.trim();
}

/** Only accept the fields in the server's form definition. Names and notes are not needed for pricing. */
function readDraft(input: unknown): Draft {
  const data = object(input);
  const service = SERVICES.find((item) => item.id === data.service);
  if (!service) throw new RateError("Unknown service.");
  const draft = newDraft(service, field(data.region));
  draft.role = service.name;
  draft.quantity = field(data.quantity);
  const values = object(data.values);
  for (const { key } of service.fields) draft.values[key] = field(values[key]);
  const decimal = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  if (!decimal.test(draft.quantity) || activeFields(draft).some(({ key, kind }) =>
    kind === "number" && !decimal.test(draft.values[key]))) {
    throw new RateError("Use decimal quantities and usage values.");
  }
  const error = validateDraft(draft);
  if (error) throw new RateError(error);
  return draft;
}

export function readBatch(input: unknown) {
  const { drafts, currency, refresh } = object(input);
  if (!Array.isArray(drafts) || drafts.length < 1 || drafts.length > 10) throw new RateError("Choose 1 to 10 services per price request.");
  if (!CURRENCIES.includes(currency as CurrencyCode)) throw new RateError("Unsupported currency.");
  return { drafts: drafts.map(readDraft), currency: currency as CurrencyCode, ...(refresh === true && { refresh: true }) };
}

type Batch = ReturnType<typeof readBatch>;
type Query = typeof queryPrices;

// Azure reuses some meters across regions. An exact regional alias can be the
// only published row, e.g. Canada Central bandwidth, LRS storage and SQL RIs.
// Prefer a primary meter's entire tier schedule when both are present.
function regionalMeters(rows: RetailItem[], allowAliases: boolean) {
  const primary = rows.filter((row) => row.isPrimaryMeterRegion !== false);
  if (!allowAliases || primary.length === rows.length) return primary;
  const key = (r: RetailItem) => JSON.stringify([r.productName, r.skuName, r.meterName, r.unitOfMeasure, r.type, r.reservationTerm]);
  const published = new Set(primary.map(key));
  return rows.filter((row) => row.isPrimaryMeterRegion !== false || !published.has(key(row)));
}

export async function quoteBatch({ drafts, currency }: Batch, query: Query = queryPrices): Promise<QuoteState[]> {
  const pending = new Map<string, ReturnType<Query>>();
  async function price(draft: Draft): Promise<Quote> {
    const metadata: Pick<Quote, "source" | "fetchedAt">[] = [];
    const lookup: Lookup = async (serviceName, filters = {}, scope) => {
      const region = scope ?? draft.region;
      const terms = [
        `serviceName eq '${escapeOData(serviceName)}'`,
        region === "global" ? "(armRegionName eq 'Global' or armRegionName eq '' or armRegionName eq 'global')" :
          `armRegionName eq '${escapeOData(region)}'`,
        ...Object.entries(filters).map(([key, value]) => `${key} eq '${escapeOData(value)}'`),
      ];
      const filter = terms.join(" and ");
      let response = pending.get(filter);
      if (!response) {
        response = query({ filter, currency, maxPages: 3 });
        pending.set(filter, response);
      }
      const { items, source, fetchedAt } = await response;
      metadata.push({ source, fetchedAt });
      const now = Date.now();
      const matches = items.filter((row) => {
        const area = row.armRegionName?.toLowerCase();
        const match = region === "global" ? area === "global" || (!area && row.location?.toLowerCase() === "global") :
          area === region.toLowerCase();
        return match && row.currencyCode === currency && row.serviceName === serviceName &&
          Number.isFinite(row.retailPrice) && row.retailPrice >= 0 &&
          (!row.effectiveStartDate || Date.parse(row.effectiveStartDate) <= now) &&
          (!row.effectiveEndDate || Date.parse(row.effectiveEndDate) >= now) &&
          Object.entries(filters).every(([key, value]) => row[key as keyof typeof row] === value);
      });
      const shared = ["Bandwidth", "Storage", "SQL Database", "Azure Kubernetes Service", "Azure App Service", "Log Analytics", "Key Vault"];
      return regionalMeters(matches, shared.includes(serviceName));
    };
    const resolve = ["vm", "disk", "sql", "app", "aks"].includes(draft.service.id) ? computeRates : usageRates;
    const parts = await resolve(draft, lookup);
    if (!parts.length || !metadata.length || parts.some((p) =>
      !Number.isFinite(p.payg) || p.payg < 0 ||
      [p.ri1, p.ri3, p.sp1, p.sp3, p.spot].some((value) =>
        value !== undefined && (!Number.isFinite(value) || value < 0)))) {
      throw new RateError("No matching Azure retail price.");
    }
    return {
      parts, currency,
      source: metadata.some((m) => m.source === "stale") ? "stale" : metadata.some((m) => m.source === "cache") ? "cache" : "live",
      fetchedAt: metadata.map((m) => m.fetchedAt).sort()[0],
    };
  }
  // The shared retail client controls request concurrency. A missing meter never erases other quotes.
  return Promise.all(drafts.map(async (draft) => {
    try {
      return { quote: await price(draft) };
    } catch (error) {
      return { error: error instanceof RateError ? error.message : retailFailureMessage(error) };
    }
  }));
}
