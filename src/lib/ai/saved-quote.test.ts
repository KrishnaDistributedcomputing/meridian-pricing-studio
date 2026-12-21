import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/ai/quotes/route";
import { aiPrices } from "@/app/api/[...slug]/ai-prices";
import { appDb } from "../estimates/app-db";
import { refreshEstimate } from "../estimates/refresh";
import { downloadVersion, fromVersion, openEstimate, type EstimateDb } from "../estimates/store";
import { runInOrg } from "../tenant";
import { AI_MODELS, aiCost, WORKLOAD_PRESETS } from "./cost";
import { quoteAmounts, quoteInput } from "./quote-input";
import { aiWorkbook, isAiQuote, matchAiQuote, priceAiQuote } from "./saved-quote";
import { tokenPrices } from "./token-prices";

const stubs = vi.hoisted(() => ({
  assertSameOrigin: vi.fn(), userFromRequest: vi.fn(), rateLimit: vi.fn(),
  checkPermission: vi.fn(), queryPrices: vi.fn(), clientKey: () => "fixture",
  withLivePrices: vi.fn((run: () => Promise<unknown>) => run()),
}));
vi.mock("../auth", () => stubs);
vi.mock("../rbac", () => stubs);
vi.mock("../azure/client", () => stubs);
vi.mock("../activity", () => ({ withActivity: (_: unknown, __: unknown, ___: unknown, ____: unknown, fn: () => Promise<Response>) => fn() }));
vi.mock("../estimates/app-db", () => ({ appDb: vi.fn() }));

const model = AI_MODELS.find(m => m.id === "gpt-5-mini")!;
const embedding = AI_MODELS.find(m => m.id === "embed-3-small")!;
const input = {
  presetId: "rag", modelId: model.id, embeddingId: embedding.id, region: "eastus",
  workload: { requestsPerDay: 5000, daysPerMonth: 30, ...WORKLOAD_PRESETS.find(p => p.id === "rag")!.workload, batchPct: 50 },
};
const rates = {
  [model.meters.input]: 0.25, [model.meters.cached!]: 0.025, [model.meters.output!]: 2, [embedding.meters.input]: 0.02,
  [model.batch!.input]: 0.125, [model.batch!.cached!]: 0.0125, [model.batch!.output]: 1,
};
const expected = quoteAmounts(aiCost(model, input.workload, rates, embedding));
const body = { name: "RAG pilot", input, expected };
const request = (data: unknown = body) => POST(new Request("https://example.org/api/ai/quotes", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
}));
const cadRates = Object.fromEntries(Object.entries(rates).map(([key, value]) => [key, value * 2]));
const cadInput = { ...input, region: "canadacentral", currency: "CAD" as const, discountPct: 35 };
const cadBody = {
  ...body, input: cadInput, expected: quoteAmounts(aiCost(model, input.workload, cadRates, embedding, 35)),
};
const fullMonth = { ...cadInput, workload: { ...cadInput.workload, daysPerMonth: 31 }, discountPct: 12.5 };
const fullMonthBody = {
  ...body, input: fullMonth, expected: quoteAmounts(aiCost(model, fullMonth.workload, cadRates, embedding, 12.5)),
};
const custom = { ...input, presetId: "chat", workload: { ...input.workload, requestsPerDay: 2500,
  inputTokens: 3200, outputTokens: 720, embeddingTokens: 150 } };
const customBody = { ...body, input: custom, expected: quoteAmounts(aiCost(model, custom.workload, rates, embedding)) };
function prices(region = "eastus", currencyCode = "USD") {
  return {
    source: "live", fetchedAt: "2026-12-20T12:00:00.000Z",
    items: Object.entries(currencyCode === "CAD" ? cadRates : rates).map(([meterName, value]) => ({
      meterName, serviceName: "Foundry Models", armRegionName: region, currencyCode,
      retailPrice: meterName === embedding.meters.input ? value / 1000 : value,
      unitOfMeasure: meterName === embedding.meters.input ? "1K" : "1M", type: "Consumption", tierMinimumUnits: 0,
    })),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  stubs.userFromRequest.mockResolvedValue({ id: "owner", orgId: "org-default" });
  stubs.rateLimit.mockResolvedValue(true);
  stubs.checkPermission.mockResolvedValue(true);
  stubs.queryPrices.mockResolvedValue(prices());
});

describe("AI quotes", () => {
  it("uses the live scope and no-store for an explicit refresh and rejects stale, malformed or throttled requests", async () => {
    const lookup = (query = "region=eastus&currency=USD", method = "POST") =>
      aiPrices(new Request("https://example.org/api/ai/prices?" + query, { method }));
    expect((await lookup(undefined, "GET")).status).toBe(200);
    expect(stubs.withLivePrices).not.toHaveBeenCalled();
    const refreshed = await lookup();
    expect(refreshed.headers.get("cache-control")).toBe("no-store");
    expect(await refreshed.json()).toMatchObject({ rates, region: "eastus", currency: "USD", source: "live" });
    expect(stubs.withLivePrices).toHaveBeenCalledOnce();
    stubs.queryPrices.mockResolvedValueOnce({ ...prices(), source: "stale" });
    expect((await lookup()).status).toBe(503);
    for (const query of ["region=eastus", "region=eastus&currency=BAD", "region=bad&currency=USD", "region=eastus&region=eastus&currency=USD"]) {
      expect((await lookup(query)).status).toBe(400);
    }
    stubs.rateLimit.mockResolvedValueOnce(false);
    expect((await lookup()).status).toBe(429);
    expect(stubs.queryPrices).toHaveBeenCalledTimes(3);
  });

  it("bounds custom quantities and allows optional embeddings independently of the workload preset", () => {
    expect(quoteInput(custom)?.workload).toEqual(custom.workload);
    expect(quoteInput({ ...input, workload: { ...input.workload, embeddingTokens: 0, cachedPct: 17, batchPct: 8 } })).toBeTruthy();
    for (const patch of [{ requestsPerDay: 0 }, { requestsPerDay: 1000001 }, { inputTokens: 64001 },
      { outputTokens: 4001 }, { cachedPct: 100 }, { batchPct: 101 }, { batchPct: -1 }, { embeddingTokens: 8001 },
      { embeddingTokens: 0.5 }, { embeddingTokens: "100" }, { embeddingTokens: null }, { extra: 1 }]) {
      expect(quoteInput({ ...input, workload: { ...input.workload, ...patch } })).toBeNull();
    }
  });
  it("retrieves comparison meters together and saves against the exact seven requested meters", async () => {
    const data = prices();
    data.items.push({ ...data.items[0], meterName: "Unrelated Global model" });
    stubs.queryPrices.mockResolvedValueOnce(data);
    const comparison = await tokenPrices("eastus", "USD");
    expect(stubs.queryPrices).toHaveBeenCalledTimes(1);
    expect(stubs.queryPrices.mock.calls[0][0].filter).toContain("productName eq 'Azure OpenAI GPT5'");
    expect(comparison.rates).toEqual(rates);
    const quote = await priceAiQuote(input, "Saved");
    expect(quote?.amounts).toEqual(expected);
    expect(stubs.queryPrices).toHaveBeenCalledTimes(2);
    for (const meter of Object.keys(rates)) expect(stubs.queryPrices.mock.calls[1][0].filter).toContain(`meterName eq '${meter}'`);
  });

  it("keeps annual amounts exact in the workbook when a discounted line falls on a half cent", async () => {
    const chat = AI_MODELS.find(item => item.id === "gpt-5.2")!;
    const data = prices();
    data.items = [chat.meters.input, chat.meters.cached!, chat.meters.output!].map((meterName, i) =>
      ({ ...data.items[0], meterName, retailPrice: [1.75, 0.175, 14][i] }));
    stubs.queryPrices.mockResolvedValueOnce(data);
    const quote = await priceAiQuote({
      ...input, presetId: "chat", modelId: chat.id, discountPct: 35,
      workload: { ...WORKLOAD_PRESETS[0].workload, requestsPerDay: 5000, daysPerMonth: 22 },
    }, "Monthly chat");
    if (!quote) throw new Error("Expected a quote");
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Uint8Array.from(await aiWorkbook(quote)).buffer);
    const sheet = book.getWorksheet("AI quote")!;
    expect(sheet.getCell("G6").value).toBe(131.38125);
    expect(sheet.getCell("H6").value).toBe(1576.575);
    expect(sheet.getCell("H9").value).toBe(Number(quote.amounts.annual));
  });

  it("accepts every preset and rejects quantities and models outside the form", () => {
    for (const preset of WORKLOAD_PRESETS) {
      expect(quoteInput({ ...input, presetId: preset.id, workload: { ...input.workload, ...preset.workload } })).toBeTruthy();
    }
    expect(quoteInput({ ...input, modelId: embedding.id })).toBeNull();
    expect(quoteInput({ ...input, workload: { ...input.workload, inputTokens: -1 } })).toBeNull();
    expect(quoteInput({ ...input, workload: { ...input.workload, inputTokens: 600, cachedPct: 40 } })).toBeNull();
    expect(quoteInput({ ...input, region: "unknown" })).toBeNull();
  });

  it("accepts each whole-day schedule offered in the form and rejects invalid month lengths", () => {
    for (let daysPerMonth = 1; daysPerMonth <= 31; daysPerMonth++) {
      const selected = { ...input, workload: { ...input.workload, daysPerMonth } };
      expect(quoteInput(selected)?.workload).toEqual(selected.workload);
    }
    for (const daysPerMonth of [0, 0.5, 22.5, 32, "22", null]) {
      expect(quoteInput({ ...input, workload: { ...input.workload, daysPerMonth } })).toBeNull();
    }
  });

  it("checks discount precision, bounds and currency before requesting rates", async () => {
    for (const discountPct of [0, 0.25, 12.35, 100]) {
      expect(quoteInput({ ...cadInput, discountPct })).toMatchObject({ currency: "CAD", discountPct });
    }
    for (const discountPct of [-1, 100.01, 1.234, "35", false]) {
      expect((await request({ ...cadBody, input: { ...cadInput, discountPct } })).status).toBe(400);
    }
    expect((await request({ ...cadBody, input: { ...cadInput, currency: "XYZ" } })).status).toBe(400);
    expect(stubs.queryPrices).not.toHaveBeenCalled();
  });

  it("refuses mixed currencies and requires approval of changed CAD prices", async () => {
    const data = prices(cadInput.region, cadInput.currency);
    data.items[0].currencyCode = "USD";
    stubs.queryPrices.mockResolvedValueOnce(data).mockResolvedValueOnce(prices(cadInput.region, cadInput.currency));
    expect((await request(cadBody)).status).toBe(503);
    const changed = await request({ ...cadBody, expected });
    expect(changed.status).toBe(409);
    expect((await changed.json()).prices).toMatchObject({ region: cadInput.region, currency: "CAD" });
    expect(appDb).not.toHaveBeenCalled();
  });

  it("keeps legacy Canadian quotes in USD when refreshing lines without currency or discount settings", async () => {
    const legacy = { ...input, region: "canadaeast" };
    stubs.queryPrices.mockResolvedValue(prices(legacy.region));
    const quote = await priceAiQuote(legacy, "Legacy");
    if (!quote) throw new Error("Expected a legacy USD quote");
    const lines = quote.estimate.lines;
    for (const line of lines) line.originalSettings.meridianAiQuote = JSON.stringify(legacy);
    const refreshed = await matchAiQuote(lines, "USD");
    expect(refreshed.every(line => line.matched)).toBe(true);
    expect(refreshed.map(line => Number(line.monthlyCost))).toEqual([90, 2.25, 112.5, 0.15]);
    expect(stubs.queryPrices).toHaveBeenLastCalledWith(expect.objectContaining({ currency: "USD" }));
    expect((await matchAiQuote(lines, "CAD")).every(line => !line.matched)).toBe(true);
  });

  it("requires the original site, a signed-in organization and create permission before querying Azure", async () => {
    stubs.assertSameOrigin.mockImplementationOnce(() => { throw new Error(); });
    expect((await request()).status).toBe(403);
    stubs.userFromRequest.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "owner" });
    expect((await request()).status).toBe(401);
    expect((await request()).status).toBe(403);
    stubs.checkPermission.mockResolvedValueOnce(false);
    expect((await request()).status).toBe(403);
    stubs.rateLimit.mockResolvedValueOnce(false);
    expect((await request()).status).toBe(429);
    expect((await request({ ...body, name: " " })).status).toBe(400);
    expect(stubs.queryPrices).not.toHaveBeenCalled();
    expect(appDb).not.toHaveBeenCalled();
  });

  it("accepts explicit zero rates, while rejecting null and conflicting rates", async () => {
    const free = prices();
    for (const row of free.items) row.retailPrice = 0;
    const ambiguous = { ...free, items: [...free.items, prices().items[3]] };
    const missing = { ...free, items: free.items.map((row, i) => i === 3 ? { ...row, retailPrice: null } : row) };
    stubs.queryPrices.mockResolvedValueOnce(free).mockResolvedValueOnce(ambiguous).mockResolvedValueOnce(missing);
    const quote = await priceAiQuote(input, "Zero rates");
    expect(quote?.amounts.monthly).toBe("0.0000000000");
    expect(quote?.estimate.lines).toHaveLength(4);
    expect(await priceAiQuote(input, "Conflicting rates")).toBeNull();
    expect(await priceAiQuote(input, "Missing rates")).toBeNull();
  });

  it("retains the entire saved quote if the region has no Batch meters or legacy settings are invalid", async () => {
    const quote = await priceAiQuote(input, "Saved");
    if (!quote) throw new Error("Expected a quote");
    const { lines } = quote.estimate;
    const region = prices();
    region.items = region.items.filter(row => !row.meterName.includes("Batch"));
    stubs.queryPrices.mockResolvedValueOnce(region);
    const previous = structuredClone(lines);
    const retained = await matchAiQuote(lines, "USD");
    expect(retained.every(row => !row.matched && row.reason.includes("Batch"))).toBe(true);
    expect(retained.map(row => row.monthlyCost)).toEqual(previous.map(row => row.monthlyCost));
    expect(lines).toEqual(previous);
    const incompatible = { ...input, workload: { ...input.workload, inputTokens: 600 } };
    for (const line of lines) line.originalSettings.meridianAiQuote = JSON.stringify(incompatible);
    expect((await matchAiQuote(lines, "USD")).every(row => !row.matched)).toBe(true);
  });

  it("rejects missing token rates, mixed regions, stale rates and unreviewed changes", async () => {
    for (const meter of Object.keys(rates)) {
      const data = prices();
      data.items = data.items.filter(row => row.meterName !== meter);
      stubs.queryPrices.mockResolvedValueOnce(data);
      expect((await request()).status).toBe(503);
    }
    stubs.queryPrices.mockResolvedValueOnce(prices("canadacentral")).mockResolvedValueOnce({ ...prices(), source: "stale" });
    expect((await request()).status).toBe(503);
    expect((await request()).status).toBe(503);
    const changed = await request({ ...body, expected: { ...expected, input: "0" } });
    expect(changed.status).toBe(409);
    expect((await changed.json()).prices.region).toBe("eastus");
    expect(appDb).not.toHaveBeenCalled();
  });

  it.each([
    { currency: "USD", payload: body, monthly: 204.9, charges: [90, 2.25, 112.5, 0.15], negotiated: false },
    { currency: "USD", payload: customBody, monthly: 118.125, charges: [36, 0.9, 81, 0.225], negotiated: false },
    { currency: "CAD", payload: cadBody, monthly: 266.37, charges: [117, 2.925, 146.25, 0.195], negotiated: true },
    { currency: "CAD", payload: fullMonthBody, monthly: 370.5275, charges: [162.75, 4.06875, 203.4375, 0.27125], negotiated: true },
  ])("persists the reviewed $currency RAG totals, workbook, permissions and refresh inputs for $payload.input.workload.daysPerMonth days", async ({
    currency, payload, monthly, charges, negotiated,
  }) => {
    const raw = new PGlite();
    try {
      for (const file of ["migrations/001_init.sql", "migrations/002_accounts.sql", ...[
        "004_teams", "005_saved_estimates", "006_rbac", "007_email_verified", "008_customers", "009_feedback",
        "010_organizations", "016_org_kind_tags", "017_estimate_comments",
      ].map(name => "db/migrations/" + name + ".sql")]) await raw.exec(await readFile(file, "utf8"));
      await raw.query("insert into users (id, username, password_hash, role) values ('owner', 'owner', 'hash', 'member')");
      const db: EstimateDb = {
        query: async <T,>(sql: string, params: unknown[] = []) => (await raw.query<T>(sql, params)).rows,
        transaction: fn => raw.transaction(tx => fn(async <T,>(sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows)),
      };
      vi.mocked(appDb).mockReturnValue(db);
      const { region } = payload.input;
      const discount = "discountPct" in payload.input ? payload.input.discountPct + "%" : "0%";
      stubs.queryPrices.mockResolvedValue(prices(region, currency));
      const result = await request(payload);
      expect(result.status).toBe(201);
      expect(result.headers.get("cache-control")).toContain("no-store");
      const saved = await result.json();
      expect(saved).toMatchObject({ region, currency, amounts: payload.expected });
      const { id } = saved;
      const opened = await runInOrg("org-default", () => openEstimate(db, "owner", id));
      if (!opened.ok) throw new Error(opened.error);
      expect(opened.versions).toEqual([1]);
      expect(opened.name).toBe(body.name);
      expect(opened.negotiated).toBe(negotiated);
      expect(opened.version.currency).toBe(currency);
      expect(Number(opened.version.monthlyTotal)).toBeCloseTo(monthly, 8);
      expect(Number(opened.version.annualTotal)).toBeCloseTo(monthly * 12, 8);
      expect(opened.lines.map(row => Number(row.monthlyCost))).toEqual(charges);
      expect(opened.lines.every(line => line.region === region)).toBe(true);
      const lines = fromVersion(opened).lines;
      expect(isAiQuote(lines)).toBe(true);
      const updated = prices(region, currency);
      updated.items[0].retailPrice *= 2;
      updated.items.find(item => item.meterName === model.batch!.input)!.retailPrice *= 2;
      stubs.queryPrices.mockResolvedValueOnce(updated);
      const checked = await matchAiQuote(lines, currency);
      expect(checked.every(line => line.matched)).toBe(true);
      expect(Number(checked[0].monthlyCost)).toBe(charges[0] * 2);
      if (negotiated) {
        stubs.queryPrices.mockResolvedValue(updated);
        const preview = await runInOrg("org-default", () => refreshEstimate(db, "owner", id, 1));
        if (!preview.ok || !("review" in preview)) throw new Error("Expected a comparison");
        expect(preview.review.blocked).toContain("saved " + discount + " MACC discount");
        expect(Number(preview.review.monthly.after)).toBeCloseTo(monthly + charges[0], 8);
        const save = await runInOrg("org-default", () => refreshEstimate(db, "owner", id, 1, preview.review));
        expect(save).toMatchObject({ ok: false, code: "invalid", error: preview.review.blocked });
        expect(await runInOrg("org-default", () => openEstimate(db, "owner", id))).toMatchObject({ versions: [1] });
      } else {
        stubs.queryPrices.mockResolvedValue(updated);
        const preview = await runInOrg("org-default", () => refreshEstimate(db, "owner", id, 1));
        if (!preview.ok || !("review" in preview)) throw new Error("Expected a comparison");
        const save = await runInOrg("org-default", () => refreshEstimate(db, "owner", id, 1, preview.review));
        if (!save.ok) throw new Error(save.error);
        const refreshed = await runInOrg("org-default", () => downloadVersion(db, "owner", id, 2));
        if (!refreshed.ok) throw new Error(refreshed.error);
        const repriced = new ExcelJS.Workbook();
        await repriced.xlsx.load(Uint8Array.from(refreshed.bytes).buffer);
        expect(repriced.getWorksheet("Estimate")!.getCell("B3").value).toBeCloseTo(monthly + charges[0]);
        expect(repriced.getWorksheet("Token rates")!.getCell("G2").value).toBe(0.375);
        expect(repriced.getWorksheet("Token rates")!.getCell("E2").value).toBe(0.25);
        expect(repriced.getWorksheet("Assumptions")!.getSheetValues().flat()).toContain("Global Standard + Global Batch");
      }
      expect(stubs.queryPrices).toHaveBeenLastCalledWith(expect.objectContaining({ currency }));
      const file = await runInOrg("org-default", () => downloadVersion(db, "owner", id, 1));
      if (!file.ok) throw new Error(file.error);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(Uint8Array.from(file.bytes).buffer);
      const sheet = book.getWorksheet("AI quote")!;
      for (const cell of ["F5", "G5", "H5"]) expect(sheet.getCell(cell).text).toContain(currency);
      expect(sheet.getCell("G10").value).toBe(monthly);
      if (negotiated) {
        const values = book.worksheets.flatMap(page => page.getSheetValues().flat()).join(" ");
        expect(values).toMatch(/MACC/i);
        expect(values).toContain(discount);
      }
      expect(book.getWorksheet("Workload")?.getCell("B7").text).toBe(String(payload.input.workload.daysPerMonth));
      expect(book.getWorksheet("Workload")?.getCell("B11").value).toBe("50%");
      expect(book.getWorksheet("Workload")?.getCell("B12").text).toContain("Batch uses separate regional rates");
      expect(sheet.getCell("C3").text).toBe("Global Standard + Global Batch");
      const rateSheet = book.getWorksheet("Token rates")!;
      expect(rateSheet.getCell("B2").text).toBe(model.meters.input);
      expect(rateSheet.getCell("D2").text).toBe(model.batch!.input);
      expect(rateSheet.getCell("F2").value).toBe(0.5);
      expect(rateSheet.getCell("G2").value).toBe(negotiated ? 0.375 : 0.1875);
      expect(rateSheet.getCell("F5").value).toBe(0);
      expect((await runInOrg("org-another", () => openEstimate(db, "owner", id))).ok).toBe(false);
      expect((await runInOrg("org-default", () => downloadVersion(db, "other", id, 1))).ok).toBe(false);
    } finally { await raw.close(); }
  }, 20_000);
});
