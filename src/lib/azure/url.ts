const HOST = "prices.azure.com";

export const RETAIL_API_VERSION = "2023-01-01-preview";

export function assertRetailUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== HOST) {
    throw new Error("Refusing a price request that does not stay on Microsoft's retail price service");
  }
  return url;
}

export function buildRetailUrl(filter: string | undefined, currency: string): string {
  const url = new URL("https://prices.azure.com/api/retail/prices");
  url.searchParams.set("api-version", RETAIL_API_VERSION);
  url.searchParams.set("currencyCode", currency);
  url.searchParams.set("meterRegion", "'primary'");
  if (filter) url.searchParams.set("$filter", filter);
  return url.toString();
}

export function escapeOData(value: string): string {
  return value.replace(/'/g, "''");
}

export function isSafeToken(value: string, pattern: RegExp, max = 120): boolean {
  return value.length > 0 && value.length <= max && pattern.test(value);
}
