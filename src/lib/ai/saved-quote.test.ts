import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/ai/quotes/route";
import { appDb } from "../estimates/app-db";
import { downloadVersion, fromVersion, openEstimate, type EstimateDb } from "../estimates/store";
import { runInOrg } from "../tenant";
import { AI_MODELS, aiCost, WORKLOAD_PRESETS } from "./cost";
import { quoteAmounts, quoteInput } from "./quote-input";
import { isAiQuote, matchAiQuote, priceAiQuote } from "./saved-quote";

const stubs = vi.hoisted(() => ({
  assertSameOrigin: vi.fn(), userFromRequest: vi.fn(), rateLimit: vi.fn(),
  checkPermission: vi.fn(), queryPrices: vi.fn(),
}));
vi.mock("../auth", () => stubs);
vi.mock("../rbac", () => stubs);
vi.mock("../azure/client", () => ({ ...stubs, withLivePrices: (run: () => Promise<unknown>) => run() }));
vi.mock("../activity", () => ({ withActivity: (_: unknown, __: unknown, ___: unknown, ____: unknown, fn: () => Promise<Response>) => fn() }));
vi.mock("../estimates/app-db", () => ({ appDb: vi.fn() }));

const model = AI_MODELS.find(m => m.id === "gpt-5-mini")!;
const embedding = AI_MODELS.find(m => m.id === "embed-3-small")!;
const input = {
  presetId: "rag", modelId: model.id, embeddingId: embedding.id, region: "eastus",
  workload: { requestsPerDay: 5000, daysPerMonth: 30, ...WORKLOAD_PRESETS.find(p => p.id === "rag")!.workload, batchPct: 50 },
};
const rates = { [model.meters.input]: 0.25, [model.meters.cached!]: 0.025, [model.meters.output!]: 2, [embedding.meters.input]: 0.02 };
const expected = quoteAmounts(aiCost(model, input.workload, rates, embedding));
const body = { name: "RAG pilot", input, expected };
const request = (data: unknown = body) => POST(new Request("https://example.org/api/ai/quotes", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
}));
function prices(region = "eastus") {
  return {
    source: "live", fetchedAt: "2026-12-20T12:00:00.000Z",
    items: Object.entries(rates).map(([meterName, value]) => ({
      meterName, serviceName: "Foundry Models", armRegionName: region, currencyCode: "USD",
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
  it("accepts every preset and rejects quantities and models outside the form", () => {
    for (const preset of WORKLOAD_PRESETS) {
      expect(quoteInput({ ...input, presetId: preset.id, workload: { ...input.workload, ...preset.workload } })).toBeTruthy();
    }
    expect(quoteInput({ ...input, modelId: embedding.id })).toBeNull();
    expect(quoteInput({ ...input, workload: { ...input.workload, inputTokens: -1 } })).toBeNull();
    expect(quoteInput({ ...input, region: "unknown" })).toBeNull();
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
    const missing = { ...free, items: [...free.items.slice(0, 3), { ...free.items[3], retailPrice: null }] };
    stubs.queryPrices.mockResolvedValueOnce(free).mockResolvedValueOnce(ambiguous).mockResolvedValueOnce(missing);
    const quote = await priceAiQuote(input, "Zero rates");
    expect(quote?.amounts.monthly).toBe("0.0000000000");
    expect(quote?.estimate.lines).toHaveLength(4);
    expect(await priceAiQuote(input, "Conflicting rates")).toBeNull();
    expect(await priceAiQuote(input, "Missing rates")).toBeNull();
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

  it("persists exactly the reviewed RAG totals, downloadable workload, permissions and refresh inputs", async () => {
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
      const result = await request();
      expect(result.status).toBe(201);
      expect(result.headers.get("cache-control")).toContain("no-store");
      const { id } = await result.json();
      const opened = await runInOrg("org-default", () => openEstimate(db, "owner", id));
      if (!opened.ok) throw new Error(opened.error);
      expect(opened.versions).toEqual([1]);
      expect(opened.name).toBe(body.name);
      expect(opened.version.currency).toBe("USD");
      expect(Number(opened.version.monthlyTotal)).toBeCloseTo(204.9, 8);
      expect(Number(opened.version.annualTotal)).toBeCloseTo(2458.8, 8);
      expect(opened.lines.map(row => Number(row.monthlyCost))).toEqual([90, 2.25, 112.5, 0.15]);
      expect(opened.lines.every(line => line.region === "eastus")).toBe(true);
      const lines = fromVersion(opened).lines;
      expect(isAiQuote(lines)).toBe(true);
      const updated = prices();
      updated.items[0].retailPrice *= 2;
      stubs.queryPrices.mockResolvedValueOnce(updated);
      const checked = await matchAiQuote(lines, "USD");
      expect(checked.every(line => line.matched)).toBe(true);
      expect(Number(checked[0].monthlyCost)).toBe(180);
      const file = await runInOrg("org-default", () => downloadVersion(db, "owner", id, 1));
      if (!file.ok) throw new Error(file.error);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(Uint8Array.from(file.bytes).buffer);
      expect(book.getWorksheet("AI quote")?.getCell("G10").value).toBe(204.9);
      expect(book.getWorksheet("Workload")?.getCell("B11").value).toBe("50%");
      expect((await runInOrg("org-another", () => openEstimate(db, "owner", id))).ok).toBe(false);
      expect((await runInOrg("org-default", () => downloadVersion(db, "other", id, 1))).ok).toBe(false);
    } finally { await raw.close(); }
  }, 20_000);
});
