import "server-only";
import { CURRENCIES } from "../pricing/types";

import { existsSync } from "node:fs";
import { join } from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "../db";
import { releaseRates, SIX_HOURS, type PublicRates } from "./release-cache";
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
  requireComplete?: boolean;
  cacheOnly?: boolean;
};

type CacheEntry = { expires: number; staleUntil: number; items: RetailItem[]; fetchedAt: string };

const hasRelease = existsSync(join(process.cwd(), ".retail-cache"));
const memory = new Map<string, CacheEntry>();
const inFlight = new Map<string,Promise<RetailResult>>();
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

/** Only expose a retry delay for a request actually blocked by Azure. */
export function retailRetrySeconds(error: unknown): number | undefined {
  // A build may receive an incomplete-quote error after an individual
  // meter was throttled. Honor the active cooldown before trying again.
  if ((error instanceof RetailError && error.code === "rate") || (collection.getStore() && Date.now()<pauseUntil)) {
    return Math.max(1, Math.ceil((pauseUntil - Date.now()) / 1000));
  }
}

type RetailResult = { items: RetailItem[]; source: "live" | "cache" | "stale"; fetchedAt: string };
// A separate build process can collect anonymous public queries without a DB.
// Never import an estimate, credentials or a customer's agreement into this scope.
const collection=new AsyncLocalStorage<Map<string,PublicRates>>();
export function collectRates<T>(rates:Map<string,PublicRates>,fn:()=>Promise<T>) {
  return collection.run(rates,fn);
}
const refreshScope = new AsyncLocalStorage<{ pending: Map<string, Promise<RetailResult>>; deadline: number }>();

/** Manual reviews bypass cached rates, but share identical lookups within that review.
 * A failed live lookup must not substitute an old price for a reviewed rate. */
export function withLivePrices<T>(fn: () => Promise<T>, budgetMs: 45_000 | 75_000 = 45_000): Promise<T> {
  return refreshScope.run({ pending: new Map(), deadline: Date.now() + budgetMs }, fn);
}

export async function queryPrices(query: PriceQuery): Promise<RetailResult> {
  const currency = query.currency || "USD";
  const maxPages = Math.min(query.maxPages ?? 4, 8);
  const ttlMs = query.ttlMs ?? 6 * 60 * 60 * 1000;
  const key = `${currency}|${maxPages}${query.requireComplete ? "!" : ""}|${query.filter ?? ""}`;
  const now = Date.now();
  const pack=collection.getStore();
  if(pack){
    if(!CURRENCIES.some(code=>code===currency)) throw new Error("Unsupported pricing currency");
    const saved=pack.get(key);
    if(saved) return {...saved,source:"cache"};
    if(query.cacheOnly) throw new Error("No captured region list");
    const items=await fetchLive(query.filter,currency,maxPages,query.requireComplete);
    const fetchedAt=new Date().toISOString();
    if(items.length) pack.set(key,{items,fetchedAt});
    return {items,fetchedAt,source:"live"};
  }
  const refresh = refreshScope.getStore();
  if (refresh) {
    if(query.cacheOnly) throw new Error("Manual review requires live prices");
    const existing = refresh.pending.get(key);
    if (existing) return existing;
    if (now >= refresh.deadline) throw new RetailError("Price review timed out", "timeout");
    const live = fetchLive(query.filter, currency, maxPages, query.requireComplete).then(async (items) => {
      const fetchedAt = new Date().toISOString();
      if (items.length) {
        remember(key, items, fetchedAt, ttlMs);
        await writeDbCache(key, items, ttlMs);
      }
      return { items, source: "live" as const, fetchedAt };
    });
    refresh.pending.set(key, live);
    return live;
  }
  // An effective end date can pass during the cache lifetime.
  const cached = (entry: Pick<CacheEntry, "items" | "fetchedAt">, source: "cache" | "stale"): RetailResult => ({
    items: selectCurrent(entry.items.filter(item => item.currencyCode === currency), now),
    source, fetchedAt: entry.fetchedAt,
  });
  const hit = memory.get(key);
  // A catalogue search may have cached this filter longer than the quote permits.
  if (hit?.items.length && hit.expires > now && Date.parse(hit.fetchedAt) + ttlMs > now) return cached(hit, "cache");

  const dbHit = await readDbCache(key);
  if (dbHit?.items.length && Date.parse(dbHit.freshUntil) > now && Date.parse(dbHit.fetchedAt) + ttlMs > now) {
    remember(key, dbHit.items, dbHit.fetchedAt, Math.min(ttlMs, Date.parse(dbHit.freshUntil) - now));
    return cached(dbHit, "cache");
  }

  const release=hasRelease ? await releaseRates(key,ttlMs,Date.now()) : undefined;
  if(release && (!dbHit || Date.parse(dbHit.fetchedAt)<Date.parse(release.fetchedAt))){
    const current=cached(release,"cache");
    if(current.items.length){
      const remaining=Math.min(ttlMs,SIX_HOURS)-(Date.now()-Date.parse(release.fetchedAt));
      if(remaining>0){
        remember(key,current.items,release.fetchedAt,remaining);
        await writeDbCache(key,current.items,Math.min(ttlMs,SIX_HOURS),release.fetchedAt);
        return current;
      }
    }
  }

  try {
    if(query.cacheOnly) throw new Error("No fresh region list");
    // Only ordinary cache misses share work. A manual refresh stays isolated
    // in its own scope and retains the original hard deadline.
    const requestKey=key+"|ttl="+ttlMs;
    let work=inFlight.get(requestKey);
    if(!work) {
      work=(async ():Promise<RetailResult>=>{
        const picked = await fetchLive(query.filter, currency, maxPages, query.requireComplete);
        const fetchedAt = new Date().toISOString();
        // An empty response cannot certify unavailability for the full cache window.
        if (picked.length) {
          remember(key, picked, fetchedAt, ttlMs);
          await writeDbCache(key, picked, ttlMs);
        }
        return { items: picked, source: "live", fetchedAt };
      })().finally(()=>inFlight.delete(requestKey));
      inFlight.set(requestKey,work);
    }
    return await work;
  } catch (error) {
    if (hit && hit.staleUntil > now) return cached(hit, "stale");
    if (dbHit && Date.parse(dbHit.fetchedAt) + 7 * 24 * 60 * 60 * 1000 > now) return cached(dbHit, "stale");
    if (error instanceof RetailError) throw error;
    throw new RetailError(error instanceof Error ? error.message : "Price request failed", "upstream");
  }
}

async function fetchLive(filter: string | undefined, currency: string, maxPages: number, requireComplete = false): Promise<RetailItem[]> {
  const items: RetailItem[] = [];
  let url = buildRetailUrl(filter, currency);
  let pages = 0;
  while (url && pages < maxPages) {
    const page = await fetchPage(url);
    if (requireComplete && page.next && pages + 1 === maxPages)
      throw new RetailError("Incomplete regional price list", "upstream");
    items.push(...page.items);
    url = page.next && pages + 1 < maxPages ? page.next : "";
    pages += 1;
    if (!page.next) break;
  }
  return selectCurrent(items.filter(item => item.currencyCode === currency));
}

export async function fetchPage(url: string): Promise<{ items: RetailItem[]; next: string | null }> {
  assertRetailUrl(url);
  return withSlot(() => fetchPageAttempt(url, 0));
}

async function fetchPageAttempt(url: string, attempt: number): Promise<{ items: RetailItem[]; next: string | null }> {
  const deadline = refreshScope.getStore()?.deadline ?? Infinity;
  if (Date.now() >= deadline) throw new RetailError("Price review timed out", "timeout");
  const waitUntil = Date.now() + 20_000;
  while (Date.now() < pauseUntil) {
    if (pauseUntil > waitUntil || pauseUntil >= deadline) throw new RetailError("Microsoft's price service asked us to slow down", "rate");
    await sleep(pauseUntil - Date.now());
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(20_000, deadline - Date.now()));
  let reading = true;
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "meridian-pricing-studio" },
      cache: "no-store",
    });
    if(collection.getStore() && !response.ok) console.warn("Retail price service",response.status,response.headers.get("retry-after"));
    noteRateLimit(response, attempt);
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      // The next attempt checks the full cooldown against its remaining budget.
      // Never shorten Microsoft's wait just to fit this request.
      return fetchPageAttempt(url, attempt + 1);
    }
    if (response.status === 429) throw new RetailError("Microsoft's price service is rate limiting requests", "rate");
    if (!response.ok) throw new RetailError(`Microsoft's price service returned ${response.status}`, "upstream");
    const body = await response.json();
    reading = false;
    return parsePage(body);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    // Fetch rejects with TypeError on a dropped socket. A partial response can
    // also fail JSON decoding. Retry once, without retrying invalid page links.
    const interrupted = reading && attempt === 0 && (error instanceof TypeError || error instanceof SyntaxError);
    if (attempt < 4 && Date.now() + 1_000 * (attempt + 1) < deadline && (timedOut || interrupted)) {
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

function noteRateLimit(response: Response, attempt: number) {
  const remaining = Number(response.headers.get("x-ms-ratelimit-remaining-retailprices-requests") ?? NaN);
  // Azure also sends the window length on successful responses with requests
  // left. A positive balance must not put the whole process into cooldown.
  const exhausted = response.status === 429 || (Number.isFinite(remaining) && remaining <= 0);
  if (!exhausted && response.status < 500) return;
  const azure = exhausted ? Number(response.headers.get("x-ms-ratelimit-retailprices-retry-after")) : 0;
  const retry = response.headers.get("retry-after");
  const standard = retry && !Number.isFinite(Number(retry)) ? (Date.parse(retry) - Date.now()) / 1000 : Number(retry);
  const seconds = Math.max(Number.isFinite(azure) ? azure : 0, Number.isFinite(standard) ? standard : 0);
  pauseUntil = Math.max(pauseUntil, Date.now() + 1000 * (seconds > 0 ? seconds : exhausted ? 5 : 2 ** attempt));
}

export function selectCurrent(items: RetailItem[], now = Date.now()): RetailItem[] {
  const current = items.filter((item) => {
    const start = item.effectiveStartDate ? Date.parse(item.effectiveStartDate) : 0;
    const end = item.effectiveEndDate ? Date.parse(item.effectiveEndDate) : Number.POSITIVE_INFINITY;
    return start <= now && end >= now;
  });

  const best = new Map<string, RetailItem>();
  for (const item of current) {
    // Azure can reuse a billing meter across multiple ARM locations and sizes.
    const key = [item.currencyCode, item.armRegionName, item.serviceName, item.productName, item.armSkuName,
      item.skuName, item.meterId, item.skuId, item.type, item.reservationTerm, item.tierMinimumUnits,
      item.meterName, item.unitOfMeasure].join("|");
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
    staleUntil: Date.parse(fetchedAt) + 7 * 24 * 60 * 60 * 1000,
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
    // Mark the lookup as still in use so the scheduled refresh keeps it fresh; at most one write a day.
    void sql("update price_cache set last_used_at = now() where cache_key = $1 and last_used_at < now() - interval '1 day'", [key]).catch(() => undefined);
    const items = JSON.parse(rows[0].payload) as RetailItem[];
    if (!Array.isArray(items)) return null;
    return { items, fetchedAt: new Date(rows[0].fetched_at).toISOString(), freshUntil: new Date(rows[0].fresh_until).toISOString() };
  } catch {
    return null;
  }
}

async function writeDbCache(key: string, items: RetailItem[], ttlMs: number, fetchedAt = new Date().toISOString()) {
  try {
    const freshUntil = new Date(Date.parse(fetchedAt) + ttlMs).toISOString();
    await sql(
      `insert into price_cache (cache_key, payload, fetched_at, fresh_until)
       values ($1, $2, $4, $3)
       on conflict (cache_key) do update set payload = excluded.payload, fetched_at = excluded.fetched_at, fresh_until = excluded.fresh_until
       where price_cache.fetched_at <= excluded.fetched_at`,
      [key, JSON.stringify(items), freshUntil, fetchedAt],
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

export type PriceRefreshRun = {
  id: number;
  trigger: string;
  startedAt: string;
  finishedAt: string | null;
  checked: number;
  refreshed: number;
  changed: number;
  failed: number;
  pruned: number;
  remaining: number;
  error: string | null;
};

const IN_USE_DAYS = 14;
const PRUNE_DAYS = 30;

/** Split a cache key back into the lookup it stands for: `${currency}|${maxPages}|${filter}`. */
export function parseCacheKey(key: string): { currency: string; maxPages: number; filter: string; requireComplete?: boolean } | null {
  const first = key.indexOf("|");
  const second = key.indexOf("|", first + 1);
  if (first < 1 || second < 0) return null;
  const currency = key.slice(0, first);
  const requireComplete = key[second - 1] === "!";
  const maxPages = Number(key.slice(first + 1, requireComplete ? second - 1 : second));
  if (!/^[A-Z]{3}$/.test(currency) || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 8) return null;
  return { currency, maxPages, filter: key.slice(second + 1), ...(requireComplete ? {requireComplete:true} : {}) };
}

/**
 * The scheduled price refresh. Re-fetches every saved lookup that has expired or will within 20 hours
 * (short of a day, so a lookup refreshed with a one-day window isn't due again at once),
 * oldest first, as long as someone used it in the last two weeks; drops lookups unused for a month.
 * Stops starting new lookups when the time budget is spent, and records the run.
 */
export async function refreshPriceCache(options: { budgetMs: number; limit?: number; trigger?: string; concurrency?: number }): Promise<PriceRefreshRun> {
  const started = Date.now();
  const limit = Math.min(Math.max(options.limit ?? 400, 1), 2000);
  const runRows = await sql<{ id: number | string }>("insert into price_refresh_runs (trigger) values ($1) returning id", [options.trigger ?? "cron"]);
  const id = Number(runRows[0].id);
  const tally = { checked: 0, refreshed: 0, changed: 0, failed: 0, pruned: 0, remaining: 0 };
  let failure: string | null = null;
  try {
    const pruned = await sql<{ n: number | string }>(
      `with gone as (delete from price_cache where last_used_at < now() - ($1 || ' days')::interval returning 1) select count(*) as n from gone`,
      [String(PRUNE_DAYS)],
    );
    tally.pruned = Number(pruned[0]?.n ?? 0);
    const due = await sql<{ cache_key: string; payload: string; fetched_at: string; fresh_until: string }>(
      `select cache_key, payload, fetched_at, fresh_until from price_cache
        where last_used_at > now() - ($1 || ' days')::interval and fresh_until < now() + interval '20 hours'
        order by fresh_until asc limit $2`,
      [String(IN_USE_DAYS), limit],
    );
    let next = 0;
    const worker = async () => {
      while (next < due.length && Date.now() - started < options.budgetMs) {
        const row = due[next++];
        tally.checked += 1;
        const lookup = parseCacheKey(row.cache_key);
        if (!lookup) { tally.failed += 1; continue; }
        // Keep each lookup's own freshness window (a day for the catalog, six hours for quotes).
        const ttlMs = Math.min(Math.max(Date.parse(row.fresh_until) - Date.parse(row.fetched_at), 60 * 60 * 1000), 7 * 24 * 60 * 60 * 1000);
        try {
          const items = await fetchLive(lookup.filter || undefined, lookup.currency, lookup.maxPages, lookup.requireComplete);
          if (!items.length) { tally.failed += 1; continue; }
          const payload = JSON.stringify(items);
          if (payload !== row.payload) tally.changed += 1;
          remember(row.cache_key, items, new Date().toISOString(), ttlMs);
          await writeDbCache(row.cache_key, items, ttlMs);
          tally.refreshed += 1;
        } catch {
          // The old copy stays and is served as stale; the next run tries again.
          tally.failed += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(options.concurrency ?? 3, 6) }, worker));
    const left = await sql<{ n: number | string }>(
      `select count(*) as n from price_cache where last_used_at > now() - ($1 || ' days')::interval and fresh_until < now() + interval '20 hours'`,
      [String(IN_USE_DAYS)],
    );
    tally.remaining = Number(left[0]?.n ?? 0);
  } catch (error) {
    failure = error instanceof Error ? error.message.slice(0, 300) : "Refresh failed";
  }
  await sql(
    `update price_refresh_runs set finished_at = now(), checked = $2, refreshed = $3, changed = $4, failed = $5, pruned = $6, remaining = $7, error = $8 where id = $1`,
    [id, tally.checked, tally.refreshed, tally.changed, tally.failed, tally.pruned, tally.remaining, failure],
  );
  return (await priceRefreshRuns(1))[0];
}

export async function priceRefreshRuns(limit = 10): Promise<PriceRefreshRun[]> {
  const rows = await sql<{ id: number | string; trigger: string; started_at: string; finished_at: string | null; checked: number; refreshed: number; changed: number; failed: number; pruned: number; remaining: number; error: string | null }>(
    "select * from price_refresh_runs order by started_at desc, id desc limit $1",
    [limit],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    trigger: row.trigger,
    startedAt: new Date(row.started_at).toISOString(),
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
    checked: Number(row.checked),
    refreshed: Number(row.refreshed),
    changed: Number(row.changed),
    failed: Number(row.failed),
    pruned: Number(row.pruned),
    remaining: Number(row.remaining),
    error: row.error,
  }));
}

/** How much is saved, how much is in use, and how old the oldest copy is. */
export async function priceCacheStats(): Promise<{ saved: number; inUse: number; due: number; oldest: string | null; newest: string | null }> {
  const rows = await sql<{ saved: number | string; in_use: number | string; due: number | string; oldest: string | null; newest: string | null }>(
    `select count(*) as saved,
            count(*) filter (where last_used_at > now() - ($1 || ' days')::interval) as in_use,
            count(*) filter (where last_used_at > now() - ($1 || ' days')::interval and fresh_until < now() + interval '20 hours') as due,
            min(fetched_at) as oldest, max(fetched_at) as newest
       from price_cache`,
    [String(IN_USE_DAYS)],
  );
  const row = rows[0];
  return {
    saved: Number(row?.saved ?? 0),
    inUse: Number(row?.in_use ?? 0),
    due: Number(row?.due ?? 0),
    oldest: row?.oldest ? new Date(row.oldest).toISOString() : null,
    newest: row?.newest ? new Date(row.newest).toISOString() : null,
  };
}
