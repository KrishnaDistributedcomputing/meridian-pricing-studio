import { afterEach, describe, expect, it, vi } from "vitest";
import * as resolver from "@/lib/azure/resolve";
import * as client from "@/lib/azure/client";
import * as regional from "@/lib/cost-models/region-prices";
import type { BomLine } from "@/lib/pricing/types";
import { publicCall, publicTools } from "./public-tools";
import type { Data } from "./contract";

const market = { region: "eastus", currency: "USD" };
const er = { ...market, architectureId: "expressroute" };
const line = { lineId: "l1", service: "Storage", sku: "SSD", meter: "Disk", unit: "1/Month", purchaseOption: "payg", quantity: "2" };
const now = new Date().toISOString();
afterEach(() => { vi.restoreAllMocks(); });

describe("Public MCP planning", () => {
  it("lists a distinct read-only catalog and provides discovery across the entire architecture library", async () => {
    expect(publicTools.map(t => t.name).sort()).toEqual([
      "architecture_get", "architecture_search", "engine_inputs", "estimate_calculate", "plan_workload", "rates_lookup",
    ]);
    expect(JSON.stringify(publicTools).length).toBeLessThan(16000);
    for (const t of publicTools) {
      expect(t.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      expect(t.annotations.readOnlyHint).toBe(true);
    }
    const ids = new Set();
    let cursor: string | undefined;
    do {
      const result = await publicCall("architecture_search", { limit: 20, ...(cursor && { cursor }) });
      for (const model of result.architectures) ids.add(model.architectureId);
      cursor = result.nextCursor;
    } while (cursor);
    expect(ids.size).toBe(55);
    const model = await publicCall("architecture_get", { architectureId: "expressroute" });
    expect(model.fields.find((f: Data) => f.key === "circuits")).toMatchObject({ minimum: 1, maximum: 2 });
    for (const engine of ["services", "ai", "avd", "fabric"]) {
      const fields = await publicCall("engine_inputs", { engine });
      expect(fields.quantitiesSchema.additionalProperties).toBe(false);
      expect(fields.currencies).toContain("CAD");
    }
  });

  it("rejects private operations, opaque IDs, arbitrary quantities and oversized lookups before fetching rates", async () => {
    const lookup = vi.spyOn(client, "queryPrices").mockRejectedValue(new Error("Unexpected lookup"));
    const price = vi.spyOn(resolver, "quoteDrafts").mockRejectedValue(new Error("Unexpected quote"));
    for (const name of ["revision_commit", "artifact_get", "review_prepare", "workspace_context", "workbook_preview", "constructor"])
      await expect(publicCall(name, {})).rejects.toThrow();
    for (const invalid of [
      { customerId: "c" }, { workspaceId: "w" }, { recordId: "r" }, { defer: true }, { providerQuotes: [] },
      { approve: true }, { credentials: {} }, { section: "record" }, { environment: "execute" }, { secondaryRegion: er.region },
      { quantities: { circuits: 0 } }, { quantities: { circuits: null } }, { quantities: { surprise: 1 } },
      { quantities: { inboundGB: 11 } }, { additionalControls: { auditGB: 5001 } },
      JSON.parse('{"quantities":{"__proto__":{}}}'),
    ]) await expect(publicCall("plan_workload", { ...er, ...invalid })).rejects.toThrow();
    const lines = Array.from({ length: 6 }, (_, i) => ({ ...line, lineId: "n" + i }));
    await expect(publicCall("estimate_calculate", { ...market, engine: "services", quantities: { lines } })).rejects.toThrow();
    await expect(publicCall("estimate_calculate", { ...er, engine: "architecture", secondaryRegion: "westus" })).rejects.toThrow();
    await expect(publicCall("estimate_calculate", { ...market, engine: "ai", quantities: { customerId: "c" } })).rejects.toThrow();
    await expect(publicCall("rates_lookup", { ...market, service: "Storage", sku: "SSD", limit: 21 })).rejects.toThrow();
    expect(lookup).not.toHaveBeenCalled();
    expect(price).not.toHaveBeenCalled();
  });

  it("reconciles selected meters and preserves unavailable prices", async () => {
    const rates = vi.spyOn(client, "queryPrices").mockResolvedValue({
      source: "live", fetchedAt: now, items: [{ serviceName: "Storage", serviceFamily: "Storage", productName: "Premium",
        location: "East US", armRegionName: "eastus", currencyCode: "USD", type: "Consumption", skuName: "SSD",
        meterName: "Disk", unitOfMeasure: "1/Month", retailPrice: 10, unitPrice: 10, tierMinimumUnits: 0, meterId: "test" }],
    });
    const lookup = await publicCall("rates_lookup", { ...market, service: "Storage", sku: "SSD" });
    expect(lookup.status).toBe("matched");
    const args = { ...market, engine: "services", quantities: { lines: [line] } };
    const quote = await publicCall("estimate_calculate", args);
    expect(quote.totals.monthly).toBe("20");
    expect(quote).not.toHaveProperty("recordId");
    rates.mockRejectedValue(new Error("Unavailable"));
    const missing = await publicCall("estimate_calculate", args);
    expect(missing.coverage).toBe("unavailable");
    expect(missing.totals.monthly).toBeNull();
  });

  it("calculates, designs and sequences recovery without assigning or saving a private destination", async () => {
    vi.spyOn(regional, "regionalPrices").mockResolvedValue(new Map());
    vi.spyOn(resolver, "quoteDrafts").mockImplementation(async drafts => ({
      fxSource: "identity", unitsPerUsd: 1, warnings: [], lines: drafts.map((draft, i): BomLine => ({
        draft, id: "line-" + i, role: String(draft.role), region: String(draft.region), serviceName: String(draft.serviceName ?? "Storage"),
        kind: "meter", priceSource: "cache", pricedCurrency: "USD", group: "Test", notes: "", serviceFamily: "Networking", sku: null,
        riBilling: "monthly", hybridBenefit: null, pricedAt: now, prices: { standard: { unit: "month", payg: 10 } },
        quantity: Number(draft.quantity ?? 1), hoursPerMonth: 730, model: "payg", components: [], spec: "Test rate",
      })),
    }));
    const bundle = await publicCall("plan_workload", { ...er, secondaryRegion: "westus", quantities: { circuits: 2 }, rtoMinutes: 120 });
    expect(bundle.section).toBe("all");
    for (const section of ["summary", "estimate", "design", "plan", "readiness"]) {
      const short = await publicCall("plan_workload", { ...er, section });
      expect(short).toMatchObject({ section, coverage: "partial", executionEnabled: false, region: er.region, currency: er.currency });
      expect(short.warnings.length).toBeGreaterThan(0);
      expect(short.exclusions).toBeInstanceOf(Array);
      expect(short[section]).toBeDefined();
      if (section !== "design") expect(short).not.toHaveProperty("design");
      if (section === "summary") {
        expect(short.summary.lines[0].sourceId).toBeTruthy();
        expect(short.summary.steps[0].phase).toBe("Preflight");
        expect(short.summary.readiness).toBe("blocked");
      }
    }
    expect(bundle.estimate.quantities.circuits).toBe(2);
    expect(bundle.estimate.defaultsUsed).toContain("storageGB");
    expect(bundle.estimate.defaultsUsed).not.toContain("circuits");
    expect(bundle.estimate.coverage).toBe("partial");
    expect(bundle.estimate.totals.monthly).toBeNull();
    expect(bundle.estimate.lines[0].monthly).toBe("20");
    expect(bundle.estimate).not.toHaveProperty("secondaryRegion");
    expect(bundle.design.targets).toMatchObject({ secondaryRegion: "westus", rtoMinutes: 120 });
    expect(bundle.design.narrative).toContain("westus");
    expect(bundle.design.flows[0].step).toBe(1);
    expect(bundle.plan.steps).toHaveLength(8);
    expect(bundle.plan.steps.every((s: Data) => s.rollback && s.approvalRequired)).toBe(true);
    expect(bundle.plan.executionEnabled).toBe(false);
    expect(bundle.readiness.status).toBe("blocked");
    expect(JSON.stringify(bundle)).not.toMatch(/"(recordId|estimateRef|designRef|planRef|readinessRef|customerId|workspaceId)"/);
  });
});
