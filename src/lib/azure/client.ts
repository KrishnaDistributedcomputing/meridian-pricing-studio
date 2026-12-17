import "server-only";

import { sql } from "../db";
import { assertRetailUrl, buildRetailUrl } from "./url";

export type SavingsPlanRate = { unitPrice: number; retailPrice: number; term: string };

export type RetailItem = {
  currencyCode: string;
  tierMinimumUnits: number;
  retailPrice: number;
  unitPrice: number;
  armRegionName: string;
  location: string;
  effectiveStartDate?: string;
  effectiveEndDate?: string;
  meterId: string;
  meterName: string;
  productName: string;
  skuName: string;
  serviceName: string;
  serviceFamily: string;
  unitOfMeasure: string;
  type: string;
  isPrimaryMeterRegion?: boolean;
  armSkuName?: string;
  reservationTerm?: string;
  savingsPlan?: SavingsPlanRate[];
  skuId?: string;
  productId?: string;
};

export type PriceQuery = {
  filter?: string;
  currency: string;
  maxPages?: number;
  ttlMs?: number;
};

type CacheEntry = { expires: number; staleUntil: number; items: RetailItem[]; fetchedAt: string };

const memory = new Map<string, CacheEntry>();
let pauseUntil = 0;
let active = 0;
const waiters: Array<() => void> = [];

class RetailError extends Error {
  constructor(
    message: string,
    readonly code: "timeout" | "rate" | "upstream",
  ) {
    super(message);
  }
}

export async function queryPrices(query: PriceQuery): Promise<{ items: RetailItem[]; source: "live" | "cache" | "stale"; fetchedAt: string }> {
  const currency = query.currency || "USD";
  const maxPages = Math.min(query.maxPages ?? 4, 8);
  const ttlMs = query.ttlMs ?? 6 * 60 * 60 * 1000;
  const key = `${currency}|${maxPages}|${query.filter ?? ""}`;
  const now = Date.now();
  const hit = memory.get(key);
  if (hit && hit.expires > now) return { items: hit.items, source: "cache", fetchedAt: hit.fetchedAt };

  const dbHit = await readDbCache(key);
  if (dbHit && Date.parse(dbHit.freshUntil) > now) {
    remember(key, dbHit.items, dbHit.fetchedAt, ttlMs);
    return { items: dbHit.items, source: "cache", fetchedAt: dbHit.fetchedAt };
  }

  try {
    const items: RetailItem[] = [];
    let url = buildRetailUrl(query.filter, currency);
    let pages = 0;
    while (url && pages < maxPages) {
      const page = await fetchPage(url);
      items.push(...page.items);
      url = page.next && pages + 1 < maxPages ? page.next : "";
      pages += 1;
      if (!page.next) break;
    }
    const picked = selectCurrent(items);
    const fetchedAt = new Date().toISOString();
    remember(key, picked, fetchedAt, ttlMs);
    await writeDbCache(key, picked, ttlMs);
    return { items: picked, source: "live", fetchedAt };
  } catch (error) {
    if (hit) return { items: hit.items, source: "stale", fetchedAt: hit.fetchedAt };
    if (dbHit) return { items: dbHit.items, source: "stale", fetchedAt: dbHit.fetchedAt };
    if (error instanceof RetailError) throw error;
    throw new RetailError(error instanceof Error ? error.message : "Price request failed", "upstream");
  }
}

export async function fetchPage(url: string): Promise<{ items: RetailItem[]; next: string | null }> {
  assertRetailUrl(url);
  return withSlot(() => fetchPageAttempt(url, 0));
}

async function fetchPageAttempt(url: string, attempt: number): Promise<{ items: RetailItem[]; next: string | null }> {
  if (Date.now() < pauseUntil) {
    const wait = pauseUntil - Date.now();
    if (wait > 20_000) throw new RetailError("Microsoft's price service asked us to slow down", "rate");
    await sleep(wait);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "meridian-pricing-studio" },
      cache: "no-store",
    });
    noteRateLimit(response);
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      const wait = Math.min(retryMs(response, attempt), 15_000);
      pauseUntil = Math.max(pauseUntil, Date.now() + wait);
      await sleep(wait);
      return fetchPageAttempt(url, attempt + 1);
    }
    if (response.status === 429) throw new RetailError("Microsoft's price service is rate limiting requests", "rate");
    if (!response.ok) throw new RetailError(`Microsoft's price service returned ${response.status}`, "upstream");
    return parsePage(await response.json());
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    if (attempt < 4 && (timedOut || (error instanceof RetailError && error.code !== "upstream"))) {
      await sleep(1_000 * (attempt + 1));
      return fetchPageAttempt(url, attempt + 1);
    }
    if (error instanceof RetailError) throw error;
    if (timedOut) throw new RetailError("The price request timed out", "timeout");
    throw new RetailError("The price request failed", "upstream");
  } finally {
    clearTimeout(timer);
  }
}

function parsePage(body: unknown): { items: RetailItem[]; next: string | null } {
  const record = body as { Items?: RetailItem[]; NextPageLink?: string };
  const items = Array.isArray(record.Items) ? record.Items : [];
  const next = record.NextPageLink ? assertRetailUrl(record.NextPageLink).toString() : null;
  return { items, next };
}

function noteRateLimit(response: Response) {
  const remaining = Number(response.headers.get("x-ms-ratelimit-remaining-retailprices-requests"));
  const retryAfter = Number(response.headers.get("x-ms-ratelimit-retailprices-retry-after"));
  if (Number.isFinite(remaining) && remaining <= 2) {
    const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 5;
    pauseUntil = Math.max(pauseUntil, Date.now() + seconds * 1000);
  }
}

function retryMs(response: Response, attempt: number): number {
  const azure = Number(response.headers.get("x-ms-ratelimit-retailprices-retry-after"));
  const standard = Number(response.headers.get("retry-after"));
  const seconds = Number.isFinite(azure) && azure > 0 ? azure : Number.isFinite(standard) && standard > 0 ? standard : 2 ** attempt;
  return seconds * 1000;
}

export function selectCurrent(items: RetailItem[], now = Date.now()): RetailItem[] {
  const current = items.filter((item) => {
    const start = item.effectiveStartDate ? Date.parse(item.effectiveStartDate) : 0;
    const end = item.effectiveEndDate ? Date.parse(item.effectiveEndDate) : Number.POSITIVE_INFINITY;
    return (Number.isNaN(start) || start <= now) && (Number.isNaN(end) || end >= now);
  });
  const pool = current.length ? current : items;
  const best = new Map<string, RetailItem>();
  for (const item of pool) {
    const key = [item.meterId, item.skuId, item.type, item.reservationTerm ?? "", item.tierMinimumUnits, item.meterName].join("|");
    const previous = best.get(key);
    const started = Date.parse(item.effectiveStartDate ?? "") || 0;
    const previousStarted = previous ? Date.parse(previous.effectiveStartDate ?? "") || 0 : -1;
    if (!previous || started >= previousStarted) best.set(key, item);
  }
  return [...best.values()];
}

function remember(key: string, items: RetailItem[], fetchedAt: string, ttlMs: number) {
  memory.set(key, {
    items,
    fetchedAt,
    expires: Date.now() + ttlMs,
    staleUntil: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  if (memory.size > 400) {
    const oldest = memory.keys().next().value;
    if (oldest) memory.delete(oldest);
  }
}

async function readDbCache(key: string): Promise<{ items: RetailItem[]; fetchedAt: string; freshUntil: string } | null> {
  try {
    const rows = await sql<{ payload: string; fetched_at: string; fresh_until: string }>(
      "select payload, fetched_at, fresh_until from price_cache where cache_key = $1",
      [key],
    );
    if (!rows[0]) return null;
    const items = JSON.parse(rows[0].payload) as RetailItem[];
    if (!Array.isArray(items)) return null;
    return { items, fetchedAt: new Date(rows[0].fetched_at).toISOString(), freshUntil: new Date(rows[0].fresh_until).toISOString() };
  } catch {
    return null;
  }
}

async function writeDbCache(key: string, items: RetailItem[], ttlMs: number) {
  try {
    const freshUntil = new Date(Date.now() + ttlMs).toISOString();
    await sql(
      `insert into price_cache (cache_key, payload, fetched_at, fresh_until)
       values ($1, $2, now(), $3)
       on conflict (cache_key) do update set payload = excluded.payload, fetched_at = now(), fresh_until = excluded.fresh_until`,
      [key, JSON.stringify(items), freshUntil],
    );
  } catch {
    // The in-memory cache still serves this process when the table is unavailable.
  }
}

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) {
    await new Promise<void>((resolve) => waiters.push(resolve));
  }
  active += 1;
  try {
    return await fn();
  } finally {
    await sleep(150);
    active -= 1;
    const next = waiters.shift();
    if (next) next();
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function retailFailureMessage(error: unknown): string {
  if (error instanceof RetailError) return error.message;
  return "Live prices are unavailable right now";
}
