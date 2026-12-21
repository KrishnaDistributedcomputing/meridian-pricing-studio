import { afterEach, describe, expect, it, vi } from "vitest";
import { blankDocument, type BomLine, type EstimateDocument } from "@/lib/pricing/types";
import type { QuoteResult } from "@/lib/azure/resolve";
import { costSheet } from "@/lib/pricing/engine";
import { sheetToCsv } from "@/lib/export-bom";
import { fieldRules, checkSheetNumbers } from "@/lib/pricing/line-input";
import { sanitizeDocument, saveSheet } from "@/lib/sheets";
import { sql } from "@/lib/db";
import { runInOrg } from "@/lib/tenant";
import { SheetQuotes, SheetSaves } from "./editor-state";

vi.mock("@/lib/db", () => ({ sql: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ sheetRbacPredicates: async () => null }));

const line: BomLine = {
  id: "vm-1", kind: "vm", role: "Datacenter web tier", serviceName: "Virtual Machines", serviceFamily: "Compute",
  group: "Web", notes: "Sized at peak load", region: "canadacentral", quantity: 2, hoursPerMonth: 730,
  model: "ri-3", riBilling: "monthly", hybridBenefit: false, spec: "2 D4s v5", sku: "Standard_D4s_v5",
  prices: { standard: { unit: "hour", payg: 0.5, ri3: 3600 } }, components: [], pricedCurrency: "CAD",
  priceSource: "snapshot", pricedAt: null, draft: { kind: "vm", os: "linux", sku: "Standard_D4s_v5", quantity: 2 },
};
const sheet = (quantity = 2) => blankDocument({ name: "Toronto", currency: "CAD", items: [{ ...line, quantity }] });
const quote = (...lines: BomLine[]): QuoteResult => ({ lines, warnings: [], unitsPerUsd: 1.4, fxSource: "live" });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("stored what-if quantities", () => {
  it("repairs stale VM specs and preserves role, notes, pricing and details across 2 → 4 → 2", () => {
    let doc = sheet();
    for (const count of [2, 4, 2]) {
      doc = sanitizeDocument(JSON.parse(JSON.stringify({ ...doc, items: [{ ...doc.items[0], quantity: count }] })));
      const vm = doc.items[0];
      expect(vm).toMatchObject({ role: line.role, notes: line.notes, quantity: count });
      expect(vm.draft.quantity).toBe(count);
      expect(vm.spec).toContain(count + " D4s v5");
      expect(vm.spec).toContain("730 h/month");
      expect(vm.spec).toContain("3 year reserved");
      expect(costSheet(doc).monthly).toBe(count * 100);
      expect(sheetToCsv(doc)).toContain(vm.spec);
    }
    const vm = sanitizeDocument({ items: [{ ...line, model: "payg", hoursPerMonth: 123.5, draft: {
      ...line.draft, disks: [{ size: "P10", count: 1 }], siteRecovery: { targetRegion: "eastus" },
    } }] }).items[0];
    for (const text of ["Pay as you go", "123.5 h/month", "P10", "Site Recovery to East US"]) expect(vm.spec).toContain(text);
  });

  it("rejects invalid VM drafts on the server without writing and accepts zero explicitly", async () => {
    for (const value of [-1, "", null, NaN, 1.5, 100001, undefined]) {
      expect(fieldRules(line, "quantity").valid(value)).toBe(false);
      vi.mocked(sql).mockResolvedValueOnce([{ document: JSON.stringify(sheet()), permission: "edit", created_at: 0, updated_at: 0 }]);
      await expect(runInOrg("test", () => saveSheet("sheet", "owner", { items: [{ ...line, quantity: value }] })))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining("Quantity") });
    }
    expect(vi.mocked(sql).mock.calls.some(([statement]) => /update sheets/i.test(statement))).toBe(false);
    for (const count of [0, 2, 100000]) {
      checkSheetNumbers(sheet(count));
      expect(sanitizeDocument(sheet(count)).items[0].quantity).toBe(count);
    }
    for (const hoursPerMonth of ["", -1, 745]) expect(() => checkSheetNumbers({ items: [{ ...line, hoursPerMonth }] })).toThrow(/Hours/);
    const metered = { items: [{ ...line, kind: "meter", quantity: 0.125, hoursPerMonth: 8760 }] };
    checkSheetNumbers(metered);
    expect(sanitizeDocument(metered).items[0].quantity).toBe(0.125);
  });
});

describe("serialized saves and output", () => {
  it("guards unsaved navigation until the last write succeeds or a draft is explicitly discarded", async () => {
    vi.useFakeTimers();
    const response = deferred<void>();
    const write = vi.fn(() => response.promise);
    const status = vi.fn();
    const saves = new SheetSaves(write, status);
    expect(saves.hasChanges).toBe(false);
    saves.stage(sheet(4));
    expect(status).toHaveBeenLastCalledWith("Unsaved changes");
    expect(saves.hasChanges).toBe(true);
    const save = saves.flush();
    expect(status).toHaveBeenLastCalledWith("Saving…");
    expect(saves.hasChanges).toBe(true);
    response.resolve();
    expect(await save).toBe(true);
    expect(saves.hasChanges).toBe(false);
    saves.stage(sheet(6));
    saves.discard();
    await vi.advanceTimersByTimeAsync(1000);
    expect(write).toHaveBeenCalledOnce();
    expect(saves.hasChanges).toBe(false);
  });

  it("flushes before the debounce and waits for success without a duplicate write", async () => {
    vi.useFakeTimers();
    const response = deferred<void>();
    const write = vi.fn(() => response.promise);
    const status = vi.fn();
    const saves = new SheetSaves(write, status);
    saves.stage(sheet(4));
    const printed = vi.fn();
    const print = saves.flush().then(ok => ok && printed());
    await vi.advanceTimersByTimeAsync(1000);
    expect(write).toHaveBeenCalledOnce();
    expect(printed).not.toHaveBeenCalled();
    response.resolve();
    await print;
    expect(printed).toHaveBeenCalledOnce();
    expect(status).toHaveBeenLastCalledWith("Saved");
  });

  it("waits for an older in-flight revision before writing and exporting the latest quantity", async () => {
    vi.useFakeTimers();
    const response = deferred<void>();
    let saved = sheet();
    const write = vi.fn(async (doc: EstimateDocument) => {
      if (doc.items[0].quantity === 4) await response.promise;
      saved = sanitizeDocument(doc);
    });
    const saves = new SheetSaves(write, vi.fn());
    saves.stage(sheet(4));
    await vi.advanceTimersByTimeAsync(700);
    saves.stage(sheet(8));
    const flush = saves.flush();
    expect(write).toHaveBeenCalledOnce();
    response.resolve();
    expect(await flush).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(write.mock.calls.map(([doc]) => doc.items[0].quantity)).toEqual([4, 8]);
    expect(sheetToCsv(saved)).toContain("Standard_D4s_v5,8,730,0,800,9600");
    expect(sheetToCsv(saved)).toContain("8 D4s v5");
    expect(costSheet(saved).monthly).toBe(800);
  });

  it("retains failed changes for retry and blocks invalid drafts", async () => {
    vi.useFakeTimers();
    const status = vi.fn();
    const write = vi.fn(async (_: EstimateDocument) => {}).mockRejectedValueOnce(new Error("Offline"));
    const saves = new SheetSaves(write, status);
    saves.stage(sheet(4), false);
    expect(await saves.flush()).toBe(false);
    expect(saves.hasChanges).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(write).not.toHaveBeenCalled();
    saves.stage(sheet(8));
    expect(await saves.flush()).toBe(false);
    expect(status).toHaveBeenLastCalledWith("Not saved", "Offline");
    expect(saves.hasChanges).toBe(true);
    expect(await saves.flush()).toBe(true);
    expect(saves.hasChanges).toBe(false);
    expect(write.mock.calls[1][0]).toBe(write.mock.calls[0][0]);
  });
});

describe("delayed pricing", () => {
  it("retains the previous valid exchange rate during a temporary lookup failure", async () => {
    const prices = new SheetQuotes();
    let doc = blankDocument({ ...sheet(), supportPlan: "standard", fxSource: "live", unitsPerUsd: 1.35 });
    const response: QuoteResult = { ...quote({ ...line, id: "vm-2" }), fxSource: "unavailable", unitsPerUsd: 1 };
    await prices.resolve(doc, undefined, Promise.resolve(response), () => doc, next => { doc = next; }, vi.fn());
    expect(doc.fxSource).toBe("live");
    expect(costSheet(doc).supportMonthly).toBeCloseTo(135);
  });
  it("applies an added line once to the renamed and already autosaved draft", async () => {
    vi.useFakeTimers();
    const prices = new SheetQuotes();
    const response = deferred<QuoteResult>();
    let doc = sheet();
    let stored = "";
    const saves = new SheetSaves(async next => { stored = JSON.stringify(next); }, vi.fn());
    const update = (next: EstimateDocument) => { doc = next; saves.stage(next); };
    const done = prices.resolve(doc, undefined, response.promise, () => doc, update, vi.fn());
    update({ ...doc, name: "Updated title" });
    await vi.advanceTimersByTimeAsync(700);
    expect(JSON.parse(stored).name).toBe("Updated title");
    const fresh = { ...line, id: "vm-2" };
    response.resolve(quote(fresh, fresh));
    await done;
    await vi.advanceTimersByTimeAsync(700);
    expect(sanitizeDocument(JSON.parse(stored))).toMatchObject({ name: "Updated title", items: [{ id: "vm-1" }, { id: "vm-2" }] });
  });

  it("matches by ID after reorder and ignores a superseded response even if it arrives first", async () => {
    const prices = new SheetQuotes();
    const old = deferred<QuoteResult>(), fresh = deferred<QuoteResult>();
    let doc = sheet();
    const target = doc.items[0];
    const update = vi.fn((next: EstimateDocument) => { doc = next; });
    const start = (request: Promise<QuoteResult>) => prices.resolve(doc, target, request, () => doc, update, vi.fn());
    const first = start(old.promise);
    const second = start(fresh.promise);
    doc = { ...doc, items: [{ ...line, id: "vm-2" }, { ...target, role: "New role", quantity: 4 }] };
    old.resolve(quote({ ...line, draft: { siteRecovery: { targetRegion: "eastus" } } }));
    await first;
    expect(update).not.toHaveBeenCalled();
    fresh.resolve(quote({ ...line, draft: { siteRecovery: { targetRegion: "westus" } } }));
    await second;
    expect(update).toHaveBeenCalledOnce();
    expect(doc.items[1]).toMatchObject({ id: "vm-1", role: "New role", quantity: 4, draft: { siteRecovery: { targetRegion: "westus" } } });
    expect(doc.items[1].spec).toContain("4 D4s v5");
  });

  it("ignores removed, replaced, unmounted or currency-mismatched lines", async () => {
    for (const newer of [null, { ...sheet(), items: [] }, { ...sheet(), currency: "USD" as const },
      { ...sheet(), items: [{ ...line, draft: {} }] }]) {
      const prices = new SheetQuotes();
      const update = vi.fn();
      await prices.resolve(sheet(), line, Promise.resolve(quote(line)), () => newer, update, vi.fn());
      expect(update).not.toHaveBeenCalled();
    }
  });
});
