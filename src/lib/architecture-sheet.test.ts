import { describe, expect, it, vi } from "vitest";
import { designFor } from "./architecture/catalog";
import { quoteDrafts } from "./azure/resolve";
import { sql } from "./db";
import { costSheet, sheetWithModel } from "./pricing/engine";
import { checkSheetPrices, sanitizeDocument, tagTemplateQuote } from "./sheets";
import { templateDrafts } from "./templates";
import { runInOrg } from "./tenant";

vi.mock("./azure/resolve", () => ({ quoteDrafts: vi.fn() }));
vi.mock("./db", () => ({ sql: vi.fn() }));
vi.mock("./rbac", () => ({ sheetRbacPredicates: async () => null }));

const template = templateDrafts("landing-zone", "")!;
const lines = sanitizeDocument({
  items: template.drafts.map((draft, index) => ({
    serviceName: draft.serviceName, role: "Quoted line", quantity: 1, draft,
    priceSource: index === 0 ? "unpriced" : "live",
    prices: { standard: { unit: "month", payg: index === 0 ? undefined : 11 } },
  })),
}).items;

describe("architecture links on what-if sheets", () => {
  it("links each quoted line to its original template role and leaves missing prices visible", () => {
    const design = designFor(template.info.id)!;
    const sheet = sanitizeDocument(tagTemplateQuote(template, lines));
    expect(sheet.architectureId).toBe("landing-zone");
    expect(sheet.items.map(line => line.architectureRole)).toEqual(template.drafts.map(draft => draft.role));
    for (const line of sheet.items) {
      expect(line).toMatchObject({ costCenter: "AZ-LANDING-ZONE", owner: design.owner, environment: design.environment });
    }
    expect(costSheet(sheet)).toMatchObject({ unpricedCount: 1, monthly: (lines.length - 1) * 11 });
  });

  it("accepts only valid attribution overrides, including their existing field limits", () => {
    const tags = { owner: "  Team  ", costCenter: "x".repeat(95), environment: "nonproduction", quantity: 500, teamSplit: [{ team: "other", pct: 100 }] };
    const first = tagTemplateQuote(template, lines, tags).items[0];
    expect(first).toMatchObject({ owner: "Team", costCenter: "x".repeat(80), environment: "nonproduction", quantity: 1 });
    expect(first.teamSplit).toBeUndefined();
    const bad = { owner: " ", costCenter: 5, environment: "unknown" };
    expect(tagTemplateQuote(template, lines, bad)).toEqual(tagTemplateQuote(template, lines));
    expect(sanitizeDocument({ architectureId: "unknown-template", items: lines }).architectureId).toBeUndefined();
    expect(sanitizeDocument({ items: lines }).architectureId).toBeUndefined();
  });

  it("retains priced lines when part of the refresh fails", async () => {
    const saved = sanitizeDocument({ items: [lines[1], lines[2], lines[3]] });
    vi.mocked(sql).mockResolvedValueOnce([{ document: JSON.stringify(saved), permission: "owner", created_at: 0, updated_at: 0 }]);
    const changed = { ...saved.items[2], prices: { standard: { unit: "month" as const, payg: 50 } } };
    vi.mocked(quoteDrafts).mockResolvedValueOnce({
      lines: [lines[0], { ...changed, priceSource: "stale" }, changed],
      warnings: ["Unavailable"], unitsPerUsd: 1, fxSource: "identity",
    });
    const refreshed = await runInOrg("test-org", () => checkSheetPrices("sheet", "user"));
    expect(refreshed?.changes.map(change => change.id)).toEqual([changed.id]);
    expect(refreshed?.kept).toEqual({ 0: "No matching Azure rate", 1: "Live rate unavailable" });
    expect(vi.mocked(sql).mock.calls.some(([query]) => /update sheets/i.test(query))).toBe(false);
    expect(refreshed?.document.items.map(line => line.prices.standard.payg)).toEqual([11, 11, 50]);
  });

  it("does not fetch live rates for view-only users", async () => {
    vi.mocked(sql).mockResolvedValueOnce([{ document: JSON.stringify({ items: lines }), permission: "view", created_at: 0, updated_at: 0 }]);
    const count = vi.mocked(quoteDrafts).mock.calls.length;
    expect(await runInOrg("test-org", () => checkSheetPrices("sheet", "viewer"))).toBeNull();
    expect(vi.mocked(quoteDrafts).mock.calls).toHaveLength(count);
  });

  it("retains the support exchange rate and user choices when only some rates are available", async () => {
    const saved = sanitizeDocument({
      currency: "CAD", supportPlan: "standard", fxSource: "live", unitsPerUsd: 1.4,
      items: [{ ...lines[1], hybridBenefit: true }, lines[2], lines[3], lines[4]],
    });
    vi.mocked(sql).mockResolvedValueOnce([{ document: JSON.stringify(saved), permission: "edit", revision: "998.23", created_at: 0, updated_at: 0 }]);
    vi.mocked(quoteDrafts).mockResolvedValueOnce({
      lines: [
        { ...lines[1], pricedCurrency: "CAD", hybridBenefit: false },
        { ...lines[2], pricedCurrency: "CAD", priceSource: "reference" },
        { ...lines[3], pricedCurrency: "USD" },
      ], warnings: [], unitsPerUsd: 1, fxSource: "unavailable",
    });
    const preview = await runInOrg("test-org", () => checkSheetPrices("sheet", "editor"));
    expect(preview?.revision).toBe("998.23");
    expect(preview?.document).toMatchObject({ unitsPerUsd: 1.4, fxSource: "live" });
    expect(preview?.document.items[0].hybridBenefit).toBe(true);
    expect(preview?.document.items.slice(1)).toEqual(saved.items.slice(1));
    expect(preview?.kept).toEqual({ 1: "Live rate unavailable", 2: "Configuration differs", 3: "No matching Azure rate" });
    expect(preview?.warnings[0]).toMatch(/exchange rate/);
  });

  it("keeps a saved Hybrid Benefit rate if only standard retail pricing was returned", async () => {
    const vm = { ...lines[1], kind: "vm", sku: "Standard_D2s_v5", draft: { sku: "Standard_D2s_v5", os: "windows" } };
    const saved = sanitizeDocument({ items: [
      { ...vm, hybridBenefit: true, prices: { ...vm.prices, ahb: { unit: "month", payg: 7 } } },
      { ...lines[2], draft: {} },
    ] });
    vi.mocked(sql).mockResolvedValueOnce([{ document: JSON.stringify(saved), permission: "owner", created_at: 0, updated_at: 0 }]);
    vi.mocked(quoteDrafts).mockResolvedValueOnce({ lines: [vm, lines[2]], warnings: [], unitsPerUsd: 1, fxSource: "identity" });
    const preview = await runInOrg("test-org", () => checkSheetPrices("sheet", "owner"));
    expect(preview?.document).toEqual(saved);
    expect(preview?.kept).toEqual({ 0: "Hybrid Benefit rate unavailable", 1: "Missing Azure configuration" });
    expect(preview?.changes).toEqual([]);
  });

  it("reprices original node counts, Redis pairs and global meters without changing the estate", async () => {
    const saved = sanitizeDocument({ items: [
      { ...lines[1], kind: "cassandra", quantity: 1, draft: { quantity: 5 } },
      { ...lines[1], kind: "redis", quantity: 2, draft: { ha: true, quantity: 1 } },
      { ...lines[1], kind: "redis", quantity: 4, draft: { ha: true, quantity: 1, unitsPerInstance: 2 } },
      { ...lines[1], kind: "redis", quantity: 2, draft: { ha: true, quantity: 2, unitsPerInstance: 1 } },
      { ...lines[1], kind: "meter", region: "Global", quantity: 3, draft: { quantity: 1 } },
    ] });
    vi.mocked(sql).mockResolvedValueOnce([{ document: JSON.stringify(saved), permission: "owner", created_at: 0, updated_at: 0 }]);
    vi.mocked(quoteDrafts).mockResolvedValueOnce({ lines: saved.items, warnings: [], unitsPerUsd: 1, fxSource: "identity" });
    await runInOrg("test-org", () => checkSheetPrices("sheet", "user"));
    const [requests] = vi.mocked(quoteDrafts).mock.calls.at(-1)!;
    expect(requests.map(d => d.quantity)).toEqual([5, 1, 2, 2, 3]);
    expect(requests[4].region).toBe("Global");
  });

  it("keeps the original component after renaming, reordering, changing models and repricing", async () => {
    const sheet = sanitizeDocument(tagTemplateQuote(template, lines, { owner: "Network", costCenter: "IT45" }));
    sheet.items.reverse();
    const first = sheet.items[0];
    first.role = "Renamed resource";
    const saved = sheetWithModel(sheet, "ri-1");
    vi.mocked(sql).mockResolvedValueOnce([{ document: JSON.stringify(saved), permission: "owner", created_at: 0, updated_at: 0 }]);
    vi.mocked(quoteDrafts).mockResolvedValueOnce({ lines: [...lines].reverse(), warnings: [], unitsPerUsd: 1, fxSource: "identity" });
    const refreshed = await runInOrg("test-org", () => checkSheetPrices("sheet", "user"));
    expect(refreshed?.document.architectureId).toBe("landing-zone");
    expect(refreshed?.document.items[0]).toMatchObject({
      id: first.id, role: "Renamed resource", architectureRole: template.drafts.at(-1)?.role,
      owner: "Network", costCenter: "IT45", environment: first.environment,
    });
  });
});
