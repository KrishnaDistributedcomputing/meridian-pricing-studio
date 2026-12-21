import type { RetailItem } from "../azure/client";
import { transferMeter } from "../azure/transfer";
import type { Draft } from "../calculator-builder";
import { tieredCost } from "../pricing/engine";
import { RateError, type Lookup, type RatePart } from "./types";

/** Every bracket must belong to exactly one consumption meter, in its published billing unit. */
function usagePart(items: RetailItem[], label: string, units: number, quantity = 1): RatePart {
  const rows = items.filter((row) => row.type === "Consumption");
  const first = rows[0];
  if (!first) throw new RateError(`No matching PAYG meter for ${label}.`);
  const prices = new Map<number, number>();
  for (const row of rows) {
    const { retailPrice: price, tierMinimumUnits: minimum } = row;
    if (row.meterId !== first.meterId || row.meterName !== first.meterName ||
        row.productName !== first.productName || row.skuName !== first.skuName ||
        row.unitOfMeasure !== first.unitOfMeasure || (prices.has(minimum) && prices.get(minimum) !== price)) {
      throw new RateError(`Multiple prices match ${label}. Choose a more specific meter.`);
    }
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(minimum) || minimum < 0) {
      throw new RateError(`Invalid retail tier for ${label}.`);
    }
    prices.set(minimum, price);
  }
  if (!prices.has(0)) throw new RateError(`Missing initial retail tier for ${label}.`);
  const tiers = Array.from(prices, ([minimum, price]) => ({ minimum, price })).sort((a, b) => a.minimum - b.minimum);
  const part: RatePart = { label, payg: tieredCost(units, tiers) * quantity };
  if (tiers.length > 1 && (first.serviceName === "Bandwidth" || first.serviceName === "Log Analytics")) {
    const meter = JSON.stringify([first.currencyCode, first.armRegionName, first.serviceName, first.productName,
      first.meterId, first.meterName, first.unitOfMeasure]);
    part.pool = { meter, units: units * quantity, tiers };
  }
  return part;
}

const GB = /^1 GB$/i;
const GB_MONTH = /^1 GB\/Month$/i;

async function blob({ values, quantity }: Draft, lookup: Lookup): Promise<RatePart[]> {
  const items = await lookup("Storage", { productName: "General Block Blob v2" });
  const tier = values.tier;
  const redundancy = values.sku === "Standard_RAGRS" ? "RA-GRS" : values.sku.slice("Standard_".length);
  const sku = `${tier} ${redundancy}`;
  const storage = `${sku} Data Stored`;
  const parts = [usagePart(items.filter((item) => item.meterName === storage && GB_MONTH.test(item.unitOfMeasure)),
    storage, Number(values.capacity), Number(quantity))];
  for (const [key, action] of [["reads", "Read"], ["writes", "Write"]]) {
    const count = Number(values[key]);
    if (!count) continue;
    // Several redundancy SKUs share one read meter. RA-GRS can also use the
    // GRS write meter. Match the SKU within that meter before counting packs.
    const name = `${sku} ${action} Operations`;
    const shared = action === "Read" ? `${tier} Read Operations` : redundancy === "RA-GRS" ? `${tier} GRS Write Operations` : undefined;
    const operation = (meter: string) => items.filter((item) => item.type === "Consumption" && item.meterName === meter);
    const matches = operation(name);
    const candidates = matches.length || !shared ? matches : operation(shared);
    const exact = candidates.filter((item) => item.skuName === sku);
    const rows = exact.length ? exact : candidates.filter((item) => item.skuName === "Standard");
    if (!rows.length) throw new RateError(`No matching PAYG meter for ${name}.`);
    const unit = rows[0].unitOfMeasure;
    const pack = /^(\d+)(K)?(?: Operations| Transactions)?$/i.exec(unit);
    const size = pack && Number(pack[1]) * (pack[2] ? 1000 : 1);
    if (!size) throw new RateError(`Unrecognized billing unit for ${name}.`);
    parts.push(usagePart(rows, rows[0].meterName, count / size, Number(quantity)));
  }
  return parts;
}

async function monitor({ values, quantity }: Draft, lookup: Lookup): Promise<RatePart[]> {
  const items = await lookup("Log Analytics");
  const ingestion = ["Analytics Logs Data Ingestion", "Analytics Logs Pay-as-you-go Data Ingestion", "Pay-as-you-go Data Ingestion"];
  const retention = ["Analytics Logs Retention", "Analytics Logs Data Retention", "Pay-as-you-go Data Retention"];
  const volume = Number(values.daily) * Number(values.days) * Number(quantity);
  const parts = [usagePart(items.filter((item) => ingestion.includes(item.meterName) && GB.test(item.unitOfMeasure)),
    "Analytics Logs ingestion", volume)];
  const extraDays = Number(values.retention) - 31;
  if (extraDays > 0) {
    // Estimate the steady-state volume beyond included retention on a 30-day month.
    parts.push(usagePart(items.filter((item) => retention.includes(item.meterName) && GB_MONTH.test(item.unitOfMeasure)),
      "Analytics Logs retention beyond 31 days", volume * extraDays / 30));
  }
  return parts;
}

async function bandwidth({ region, values, quantity }: Draft, lookup: Lookup): Promise<RatePart[]> {
  // Pool the paths before filling each volume tier so the free bracket is used once per line.
  const volume = Number(values.traffic) * Number(quantity);
  const meter = transferMeter(region, values.sku === "Inter-region transfer" ? values.destination || "" : undefined);
  if (!meter) throw new RateError("Choose a different destination region.");
  const { productName, meterName, scope } = meter;
  const items = await lookup("Bandwidth", { productName, meterName }, scope);
  return [usagePart(items.filter((item) => GB.test(item.unitOfMeasure)), meterName, volume)];
}

export async function usageRates(draft: Draft, lookup: Lookup): Promise<RatePart[]> {
  switch (draft.service.id) {
    case "blob": return blob(draft, lookup);
    case "monitor": return monitor(draft, lookup);
    case "network": return bandwidth(draft, lookup);
    case "catalog": {
      const v = draft.values;
      const meterName = v.meter.trim();
      const items = await lookup(v.service.trim(), { productName: v.product.trim(), meterName });
      const matches = items.filter((item) => item.unitOfMeasure === v.unit.trim() &&
        (item.armSkuName || item.skuName || item.meterName) === v.sku.trim());
      // The custom form counts published billing units, including packs of operations.
      return [usagePart(matches, meterName, Number(v.usage) * Number(draft.quantity))];
    }
    default: throw new RateError("This service has no usage pricing rule.");
  }
}
