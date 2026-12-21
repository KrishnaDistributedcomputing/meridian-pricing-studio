import { describe, expect, it } from "vitest";
import { costSheet } from "@/lib/pricing/engine";
import { blankDocument, type BomLine } from "@/lib/pricing/types";
import { bomView } from "./bom-view";

function line(id: string, rate: number, group = ""): BomLine {
  return {
    id, role: id, group, kind: "vm", serviceName: "Virtual Machines", serviceFamily: "Compute",
    region: "canadacentral", sku: "Standard_D4s_v5", spec: "", notes: "", quantity: 1,
    model: "payg", hoursPerMonth: 730, riBilling: "monthly", hybridBenefit: null,
    prices: { standard: { unit: "hour", payg: rate } }, components: [], draft: {},
    pricedCurrency: "USD", priceSource: "live", pricedAt: null,
  };
}

const items = [line("database", 3, "prod"), line("web A", 1, "prod"), line("web B", 2)];
const cost = costSheet(blankDocument({ items }));
const defaults = { query: "", groupBy: "none", sort: null, page: 1, pageSize: 25 } as const;

describe("what-if sheet line view", () => {
  it("keeps source indices and document order when sorting filtered results by price", () => {
    const view = bomView(items, cost, {
      ...defaults, query: "  WEB ", sort: { key: "monthly", dir: "desc" },
    });
    expect(view.total).toBe(2);
    expect(view.groups[0].rows.map(({ index, line }) => [index, line.id])).toEqual([[2, "web B"], [1, "web A"]]);
    expect(items.map((item) => item.id)).toEqual(["database", "web A", "web B"]);
  });

  it("clamps the page and groups only the visible rows", () => {
    const view = bomView(items, cost, { ...defaults, groupBy: "tag", page: 4, pageSize: 2 });
    expect(view.currentLinePage).toBe(2);
    expect(view.linePages).toBe(2);
    expect(view.groups).toEqual([{ label: "Untagged", rows: [{ line: items[2], index: 2 }] }]);
  });

  it("groups by service family without dropping any lines", () => {
    const view = bomView(items, cost, { ...defaults, groupBy: "service" });
    expect(view.groups.map((group) => group.label)).toEqual(["Compute"]);
    expect(view.groups[0].rows.map((row) => row.index)).toEqual([0, 1, 2]);
  });

  it("shows an empty first page when nothing matches", () => {
    const view = bomView(items, cost, { ...defaults, query: "unknown", page: 3 });
    expect(view).toMatchObject({ currentLinePage: 1, linePages: 1, total: 0, groups: [{ rows: [] }] });
  });

  it("allows reordering only in the original sheet order", () => {
    expect(bomView(items, cost, defaults).canReorder).toBe(true);
    expect(bomView(items, cost, { ...defaults, query: "web" }).canReorder).toBe(false);
    expect(bomView(items, cost, { ...defaults, sort: { key: "line", dir: "asc" } }).canReorder).toBe(false);
    expect(bomView(items, cost, { ...defaults, groupBy: "tag" }).canReorder).toBe(false);
  });
});
