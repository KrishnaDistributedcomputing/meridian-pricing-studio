import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_MODELS } from "@/lib/ai/cost";
import * as token from "@/lib/ai/token-prices";
import * as auth from "@/lib/auth";
import * as avd from "@/lib/avd/retail";
import * as azure from "@/lib/azure/client";
import * as fx from "@/lib/azure/resolve";
import * as calculator from "@/lib/calculator/quote";
import type { QuoteState } from "@/lib/calculator/types";
import { demoPrices } from "@/lib/demo-prices";
import * as fabric from "@/lib/fabric/retail";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { GET, POST } from "./route";

const url = "https://example.test/api/demo/prices";
const refresh = () => new Request(url, { method: "POST", headers: { "sec-fetch-site": "same-origin" } });
const region = "canadacentral";
const fetchedAt = "2026-12-20T08:00:00.000Z";
const oldest = "2026-12-20T06:00:00.000Z";
const mini = AI_MODELS.find(model => model.id === "gpt-5-mini")!;
const meters = [...Object.values(mini.meters), ...Object.values(mini.batch!)];
const ai = {
  source: "live" as const, fetchedAt, region: "eastus", currency: "USD",
  rates: Object.fromEntries(meters.map((name, i) => [name, i + 1])),
};
const capacity = {
  region, source: "live" as const, pricedAt: fetchedAt, payg: 0.23, hot: .021,
  cool: null, cold: null, cache: null, hotDr: null, coolDr: null, coldDr: null,
  spark: null, ri1: null, ri3: null,
};
const desktop = {
  region, pricedAt: fetchedAt, externalAvailable: false, cached: false,
  rates: { payg: .51, reserved: .3, savings: .33, files: .17, disk: 24 },
};
function prices(): QuoteState[] {
  const base = { source: "live" as const, fetchedAt, currency: "USD" };
  return [
    { quote: { ...base, parts: [{ label: "Compute", payg: 146, flexible: true, ri1: 84 }] } },
    { quote: { ...base, parts: [{ label: "P10", payg: 21 }] } },
  ];
}

describe("demo rate card", () => {
  beforeEach(() => {
    vi.spyOn(auth, "rateLimit").mockResolvedValue(true);
    vi.spyOn(azure, "withLivePrices");
    vi.spyOn(calculator, "quoteBatch").mockResolvedValue(prices());
    vi.spyOn(token, "tokenPrices").mockResolvedValue(ai);
    vi.spyOn(fabric, "fabricRates").mockResolvedValue(capacity);
    vi.spyOn(avd, "avdRetail").mockResolvedValue(desktop);
    vi.spyOn(fx, "unitsPerUsd").mockResolvedValue({ source: "live", unitsPerUsd: 1.35, fetchedAt: oldest });
  });
  afterEach(() => vi.restoreAllMocks());

  it("uses a 730-hour Linux VM, separate P10 disk, monthly reservation, six token prices and the oldest lookup time", async () => {
    const card = await demoPrices();
    expect(card).toEqual({
      source: "live", fetchedAt: oldest, hourly: .2, reservedMonthly: 84, disk: 21, aiRegion: "eastus",
      tokens: ai.rates, avd: desktop.rates, fabric: capacity, cadPerUsd: 1.35,
    });
    const { currency, drafts: [vm, disk] } = vi.mocked(calculator.quoteBatch).mock.calls[0][0];
    expect(currency).toBe("USD");
    expect(vm).toMatchObject({ region, quantity: "1", values: {
      os: "Linux", sku: "Standard_D4s_v5", hours: "730", osDisk: "Price separately",
    } });
    expect(disk).toMatchObject({ region, quantity: "1", values: { sku: expect.stringMatching(/^P10 /), replicas: "LRS" } });
    expect(token.tokenPrices).toHaveBeenCalledWith("eastus", "USD", meters, expect.any(Function));
    expect(avd.avdRetail).toHaveBeenCalledWith(region, expect.any(Function));
    expect(fabric.fabricRates).toHaveBeenCalledWith(region, false, expect.any(Function));
    expect(fx.unitsPerUsd).toHaveBeenCalledWith("CAD", expect.any(Function));
  });

  it.each(meters)("refuses to invent a rate for %s", async name => {
    const rates = { ...ai.rates };
    delete rates[name];
    vi.mocked(token.tokenPrices).mockResolvedValueOnce({ ...ai, rates });
    await expect(demoPrices()).rejects.toThrow();
  });

  it("rejects incomplete or stale sources without sending partial estimates", async () => {
    const noRi = prices();
    delete noRi[0].quote!.parts[0].ri1;
    const stale = prices();
    stale[1].quote!.source = "stale";
    vi.mocked(calculator.quoteBatch).mockResolvedValueOnce(noRi).mockResolvedValueOnce(stale);
    await expect(demoPrices()).rejects.toThrow();
    await expect(demoPrices()).rejects.toThrow();
    vi.mocked(fabric.fabricRates).mockResolvedValueOnce({ ...capacity, hot: null });
    await expect(demoPrices()).rejects.toThrow();
    vi.mocked(avd.avdRetail).mockResolvedValueOnce({ ...desktop, rates: { ...desktop.rates, files: undefined } });
    await expect(demoPrices()).rejects.toThrow();
    vi.mocked(fx.unitsPerUsd).mockResolvedValueOnce({ source: "unavailable", unitsPerUsd: 1 });
    await expect(demoPrices()).rejects.toThrow();
    vi.mocked(token.tokenPrices).mockRejectedValueOnce(new Error("upstream detail"));
    const response = await GET(new Request(url));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toMatch(/upstream detail|hourly/);
  });

  it("reports cache on GET and bypasses it on a same-origin refresh", async () => {
    vi.mocked(avd.avdRetail).mockResolvedValueOnce({ ...desktop, cached: true });
    const response = await GET(new Request(url));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({ source: "cache", disk: 21 });
    expect(azure.withLivePrices).not.toHaveBeenCalled();
    expect(await (await POST(refresh())).json()).toMatchObject({ source: "live", hourly: .2 });
    expect(azure.withLivePrices).toHaveBeenCalledOnce();
    vi.mocked(token.tokenPrices).mockResolvedValueOnce({ ...ai, source: "cache" });
    expect((await POST(refresh())).status).toBe(503);
  });

  it("shares simultaneous reads and refreshes in separate groups", async () => {
    const responses = await Promise.all([GET(new Request(url)), POST(refresh()), GET(new Request(url)), POST(refresh())]);
    expect(responses.map(item => item.status)).toEqual([200, 200, 200, 200]);
    expect(calculator.quoteBatch).toHaveBeenCalledTimes(2);
    expect(azure.withLivePrices).toHaveBeenCalledOnce();
    expect(auth.rateLimit).toHaveBeenCalledTimes(4);
  });

  it("checks origin, fixed scope and separate rate limits before looking up prices", async () => {
    expect((await POST(new Request(url, { method: "POST" }))).status).toBe(403);
    expect((await GET(new Request(url + "?region=centralus"))).status).toBe(400);
    vi.mocked(auth.rateLimit).mockResolvedValue(false);
    expect((await GET(new Request(url))).status).toBe(429);
    expect((await POST(refresh())).status).toBe(429);
    expect(auth.rateLimit).toHaveBeenCalledWith("demo:lookup:local", RETAIL_LIMITS.lookup.limit, 60);
    expect(auth.rateLimit).toHaveBeenCalledWith("demo:refresh:local", RETAIL_LIMITS.quote.limit, 60);
    expect(calculator.quoteBatch).not.toHaveBeenCalled();
  });
});
