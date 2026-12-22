import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({ sql: vi.fn(async () => []) }));
vi.mock("../auth", () => ({ clientKey: () => "fixture", rateLimit: async () => true }));

const remaining = "x-ms-ratelimit-remaining-retailprices-requests";
const windowHeader = "x-ms-ratelimit-retailprices-retry-after";
const request = () => new Request("https://example.org/api/ai/prices?region=eastus&currency=USD", { method: "POST" });
const ok = (balance: number) => Response.json({ Items: [] }, { headers: { [remaining]: String(balance), [windowHeader]: "60" } });
const upstream = vi.fn<() => Promise<Response>>();

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal("fetch", upstream.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function refresh() {
  const { aiPrices } = await import("@/app/api/[...slug]/ai-prices");
  const response = aiPrices(request());
  await vi.runAllTimersAsync();
  return response;
}

describe("Azure retail cooldowns and retries", () => {
  it("never sends a cache-only region request to Microsoft or accepts it for a manual refresh",async()=>{
    const {queryPrices,withLivePrices}=await import("./client");
    const q={currency:"USD",filter:"serviceName eq 'Storage'",requireComplete:true,cacheOnly:true};
    await expect(queryPrices(q)).rejects.toThrow("No fresh region list");
    await expect(withLivePrices(()=>queryPrices(q))).rejects.toThrow("Manual review requires live prices");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("shares a simultaneous retail lookup but keeps a manual refresh independent",async()=>{
    const {queryPrices,withLivePrices}=await import("./client");
    upstream.mockResolvedValueOnce(ok(8)).mockResolvedValueOnce(ok(7));
    const query={currency:"USD",filter:"serviceName eq 'Storage'"};
    const result=Promise.all([queryPrices(query),queryPrices(query),withLivePrices(()=>queryPrices(query))]);
    await vi.runAllTimersAsync();
    expect((await result).length).toBe(3);
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("retries an empty regional response on the next request instead of caching it for hours",async()=>{
    const {queryPrices} = await import("./client");
    upstream.mockResolvedValueOnce(ok(8)).mockResolvedValueOnce(ok(7));
    const query = {filter:"armRegionName eq 'northcentralus' and serviceName eq 'API Management'",currency:"USD"};
    for (let attempt=0;attempt<2;attempt++) {
      const lookup = queryPrices(query);
      await vi.runAllTimersAsync();
      expect((await lookup).source).toBe("live");
    }
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("uses remaining calls, then honours an exhausted window for the full requested period", async () => {
    upstream.mockResolvedValueOnce(ok(2)).mockResolvedValueOnce(ok(1)).mockResolvedValueOnce(ok(0)).mockResolvedValueOnce(ok(9));
    for (let i = 0; i < 3; i++) expect((await refresh()).status).toBe(200);
    const blocked = await refresh();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    expect(await blocked.json()).toMatchObject({ error: expect.stringContaining("60 seconds") });
    expect(upstream).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await refresh()).status).toBe(200);
  });

  it("respects an explicit 429 even if the remaining call header is positive", async () => {
    upstream.mockResolvedValueOnce(new Response(null, { status: 429, headers: {
      [remaining]: "1", [windowHeader]: "60", "retry-after": "75",
    } }));
    const response = await refresh();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("75");
    expect(upstream).toHaveBeenCalledOnce();
  });

  it("waits out a short retry-after and uses the new response", async () => {
    upstream.mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "3" } })).mockResolvedValueOnce(ok(9));
    const start = Date.now();
    expect((await refresh()).status).toBe(200);
    expect(Date.now() - start).toBeGreaterThanOrEqual(3000);
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("retries one dropped connection or truncated response, then fails closed", async () => {
    upstream.mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(ok(9));
    expect((await refresh()).status).toBe(200);
    upstream.mockResolvedValueOnce(new Response('{"Items":[')).mockResolvedValueOnce(ok(8));
    expect((await refresh()).status).toBe(200);
    upstream.mockRejectedValue(new TypeError("fetch failed"));
    expect((await refresh()).status).toBe(502);
    expect(upstream).toHaveBeenCalledTimes(6);
  });

  it("never reuses a truncated price search as a complete region list",async()=>{
    const {queryPrices,parseCacheKey}=await import("./client");
    const page=()=>Response.json({Items:[],NextPageLink:"https://prices.azure.com/api/retail/prices?next=1"});
    const q={filter:"serviceName eq 'Storage'",currency:"USD",maxPages:1,requireComplete:true};
    expect(parseCacheKey("USD|1!|"+q.filter)).toEqual(q);
    upstream.mockResolvedValueOnce(page());
    const result=expect(queryPrices(q)).rejects.toThrow("Incomplete regional price list");
    await vi.runAllTimersAsync();
    await result;
  });

  it("never retries a rejected filter or invalid next-page URL", async () => {
    upstream.mockResolvedValueOnce(new Response(null, { status: 400 }));
    expect((await refresh()).status).toBe(502);
    upstream.mockResolvedValueOnce(Response.json({ Items: [], NextPageLink: "bad URL" }));
    expect((await refresh()).status).toBe(502);
    expect(upstream).toHaveBeenCalledTimes(2);
  });
});
