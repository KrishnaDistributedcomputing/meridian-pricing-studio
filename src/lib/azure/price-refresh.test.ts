import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const db = new PGlite();
vi.mock("../db", () => ({
  sql: async (text: string, params: unknown[] = []) => (await db.query(text, params)).rows,
}));

const { parseCacheKey, priceCacheStats, priceRefreshRuns, refreshPriceCache } = await import("./client");

const item = (price: number) => ({
  currencyCode: "USD", tierMinimumUnits: 0, retailPrice: price, unitPrice: price, armRegionName: "eastus", location: "US East",
  effectiveStartDate: "2026-01-01T00:00:00Z", meterId: "m1", meterName: "D4s v5", productName: "Virtual Machines Dsv5 Series",
  skuName: "D4s v5", serviceName: "Virtual Machines", serviceFamily: "Compute", unitOfMeasure: "1 Hour", type: "Consumption", armSkuName: "Standard_D4s_v5",
});

beforeAll(async () => {
  for (const dir of ["migrations", "db/migrations"]) {
    for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(`${dir}/${file}`, "utf8"));
    }
  }
  // Offsets in hours from now: when it was fetched, when it stops being fresh, when it was last used.
  const insert = (key: string, price: number, fetched: number, freshUntil: number, used: number) =>
    db.query(
      `insert into price_cache (cache_key, payload, fetched_at, fresh_until, last_used_at)
       values ($1, $2, now() + make_interval(hours => $3), now() + make_interval(hours => $4), now() + make_interval(hours => $5))`,
      [key, JSON.stringify([item(price)]), fetched, freshUntil, used],
    );
  // Expired and in use: refreshed, and Microsoft's price has changed.
  await insert("USD|2|serviceName eq 'Virtual Machines' and armRegionName eq 'eastus'", 0.19, -48, -24, 0);
  // Expires within a day and used three days ago: refreshed.
  await insert("EUR|2|serviceName eq 'Azure Bastion'", 0.25, -24, 2, -72);
  // Fresh for days: left alone.
  await insert("USD|1|serviceName eq 'Storage'", 0.02, 0, 120, 0);
  // Not used for 20 days: kept but not refreshed. Not used for 40 days: removed.
  await insert("USD|1|serviceName eq 'Old one'", 1, -480, -456, -480);
  await insert("USD|1|serviceName eq 'Forgotten'", 1, -960, -936, -960);
});

afterAll(() => vi.unstubAllGlobals());

describe("scheduled price refresh", () => {
  it("parses cache keys back into lookups", () => {
    expect(parseCacheKey("USD|2|serviceName eq 'A|B'")).toEqual({ currency: "USD", maxPages: 2, filter: "serviceName eq 'A|B'" });
    expect(parseCacheKey("usd|2|x")).toBeNull();
    expect(parseCacheKey("USD|9|x")).toBeNull();
  });

  it("refreshes expiring lookups people still use, prunes unused ones and records the run", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const parsed = new URL(String(url));
      calls.push(`${parsed.searchParams.get("currencyCode")} ${parsed.searchParams.get("$filter")}`);
      return new Response(JSON.stringify({ Items: [{ ...item(0.214), currencyCode: parsed.searchParams.get("currencyCode") }], NextPageLink: null }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const run = await refreshPriceCache({ budgetMs: 10_000, trigger: "test" });
    expect(run).toMatchObject({ trigger: "test", refreshed: 2, changed: 2, failed: 0, pruned: 1, remaining: 0 });
    expect(calls).toHaveLength(2);
    expect(calls).toContain("EUR serviceName eq 'Azure Bastion'");
    const rows = (await db.query<{ cache_key: string; payload: string; fresh_until: string }>("select cache_key, payload, fresh_until from price_cache order by cache_key")).rows;
    expect(rows.map((row) => row.cache_key)).not.toContain("USD|1|serviceName eq 'Forgotten'");
    const vm = rows.find((row) => row.cache_key.includes("Virtual Machines"))!;
    expect(JSON.parse(vm.payload)[0].retailPrice).toBe(0.214);
    // Keeps the lookup's own freshness window (a day here).
    expect(Date.parse(vm.fresh_until) - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect((await priceRefreshRuns(1))[0].id).toBe(run.id);
    const stats = await priceCacheStats();
    expect(stats).toMatchObject({ saved: 4, inUse: 3, due: 0 });
  });

  it("keeps the old copy and counts a failure when Microsoft doesn't answer", async () => {
    await db.query("update price_cache set fresh_until = now() - interval '1 hour' where cache_key like 'USD|1|serviceName eq ''Storage''%'");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("busy", { status: 400 })));
    const run = await refreshPriceCache({ budgetMs: 10_000, trigger: "test" });
    expect(run).toMatchObject({ refreshed: 0, failed: 1, remaining: 1 });
    const storage = (await db.query<{ payload: string }>("select payload from price_cache where cache_key = $1", ["USD|1|serviceName eq 'Storage'"])).rows[0];
    expect(JSON.parse(storage.payload)[0].retailPrice).toBe(0.02);
  }, 30_000);
});

describe("effective retail dates", () => {
  it("keeps shared meter IDs separate across regions, currencies and sizes", async () => {
    const { selectCurrent } = await import("./client");
    const rows = [item(0.192), { ...item(0.214), armRegionName: "canadacentral" },
      { ...item(0.26), currencyCode: "CAD" }, { ...item(0.096), armSkuName: "Standard_D2s_v5" }];
    expect(selectCurrent([...rows, { ...item(9), effectiveStartDate: "invalid" }], Date.parse("2026-09-01"))).toEqual(rows);
  });

  it("does not substitute an expired or future rate when there is no current rate", async () => {
    const { selectCurrent } = await import("./client");
    const rows = [
      { ...item(1), effectiveEndDate: "2026-04-01T00:00:00Z" },
      { ...item(4), effectiveStartDate: "2026-12-01T00:00:00Z" },
    ];
    expect(selectCurrent(rows, Date.parse("2026-09-01"))).toEqual([]);
    expect(selectCurrent([...rows, item(2)], Date.parse("2026-09-01"))).toEqual([item(2)]);
  });
});

describe("manual Azure price reviews", () => {
  it("bypasses a warm cache, coalesces repeats per review and fails closed without replacing good rates", async () => {
    const { queryPrices, withLivePrices } = await import("./client");
    const query = { currency: "USD", filter: "serviceName eq 'manual-review-test'" };
    const fetch = vi.fn(async () => Response.json({ Items: [item(0.21)] }));
    vi.stubGlobal("fetch", fetch);
    expect((await queryPrices(query)).source).toBe("live");
    fetch.mockImplementation(async () => Response.json({ Items: [item(0.18)] }));
    const batch = await withLivePrices(() => Promise.all([queryPrices(query), queryPrices(query)]));
    expect(batch.map(x => [x.source, x.items[0].retailPrice])).toEqual([["live", 0.18], ["live", 0.18]]);
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockImplementation(async () => new Response("", { status: 400 }));
    await expect(withLivePrices(() => queryPrices(query))).rejects.toThrow();
    expect((await queryPrices(query)).items[0].retailPrice).toBe(0.18);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

it("honours the quote freshness window when a catalogue previously requested a longer cache lifetime", async () => {
  const { queryPrices } = await import("./client");
  const filter = "serviceName eq 'quote-freshness'";
  await db.query(
    "insert into price_cache (cache_key, payload, fetched_at, fresh_until) values ($1, $2, now() - interval '7 hours', now() + interval '17 hours')",
    ["USD|4|" + filter, JSON.stringify([item(0.19)])],
  );
  const query = { currency: "USD", filter };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ Items: [item(0.26)] })));
  expect((await queryPrices({ ...query, ttlMs: 86400000 })).source).toBe("cache");
  const result = await queryPrices(query);
  expect(result.source).toBe("live");
  expect(result.items[0].retailPrice).toBe(0.26);
});
