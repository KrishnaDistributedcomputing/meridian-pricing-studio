import "server-only";

import { sql } from "./db";
import { COSTING_LIBRARY, fetchOfficialUpdates, type NewsArticle } from "./news-feed";

const KEY = "azure-news-v1";
const FRESH_MS = 30 * 60 * 1000;

export type NewsPayload = {
  updates: NewsArticle[];
  library: NewsArticle[];
  fetchedAt: string | null;
  stale: boolean;
};

const memory = globalThis as unknown as { news?: { at: number; payload: NewsPayload } };

export async function getAzureNews(): Promise<NewsPayload> {
  const cached = memory.news && Date.now() - memory.news.at < FRESH_MS ? memory.news.payload : await readCache();
  if (cached && !cached.stale) return cached;
  try {
    const updates = await fetchOfficialUpdates();
    if (!updates.length) return cached ?? empty(true);
    const payload: NewsPayload = { updates, library: COSTING_LIBRARY, fetchedAt: new Date().toISOString(), stale: false };
    memory.news = { at: Date.now(), payload };
    await writeCache(payload).catch(() => undefined);
    return payload;
  } catch {
    return cached ?? empty(true);
  }
}

function empty(stale: boolean): NewsPayload {
  return { updates: [], library: COSTING_LIBRARY, fetchedAt: null, stale };
}

async function readCache(): Promise<NewsPayload | null> {
  try {
    const rows = await sql<{ payload: string; fetched_at: string | Date }>(
      "select payload, fetched_at from feed_cache where cache_key = $1",
      [KEY],
    );
    if (!rows[0]) return null;
    const fetchedAt = new Date(rows[0].fetched_at);
    const payload = JSON.parse(rows[0].payload) as NewsPayload;
    const fresh = Date.now() - fetchedAt.getTime() < FRESH_MS;
    const next = { ...payload, library: COSTING_LIBRARY, stale: !fresh };
    if (fresh) memory.news = { at: fetchedAt.getTime(), payload: next };
    return next;
  } catch {
    return null;
  }
}

async function writeCache(payload: NewsPayload): Promise<void> {
  await sql(
    `insert into feed_cache (cache_key, payload, fetched_at) values ($1, $2, now())
     on conflict (cache_key) do update set payload = excluded.payload, fetched_at = now()`,
    [KEY, JSON.stringify(payload)],
  );
}
