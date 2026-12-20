import { describe, expect, it } from "vitest";
import { chargeTargets, exampleCosts, hub, hubCharges, hubIds, hubSettings, paths, type HubCostLine } from "./hub";

describe("hub-and-spoke reference architecture", () => {
  it("terminates site traffic at the VM, then inspects both independent Private Link paths", () => {
    expect(paths.map((path) => path.nodes)).toEqual([
      ["site", "vpn", "firewall", "vm"], ["vm", "firewall", "sqlPe", "sql"], ["vm", "firewall", "blobPe", "blob"],
    ]);
    expect(hub.sqlPe.cidr).not.toEqual(hub.blobPe.cidr);
    expect(hubIds).toHaveLength(15);
    expect(hubSettings("hub")[0].value).toContain("peering");
  });

  it("keeps the example complete without charging for boundary nodes", () => {
    const data = hubCharges(exampleCosts);
    expect(data.missing).toEqual([]);
    expect(data.unmatched).toEqual([]);
    expect(data.costs.get("firewall")).toBe(1235);
    expect(data.costs.get("appSubnet")).toBe(0);
    expect(data.costs.get("site")).toBeNull();
    expect(data.subtotal).toEqual(exampleCosts.reduce((sum, item) => sum + item.monthly!, 0));
    expect(new Set(exampleCosts.map((item) => item.id)).size).toBe(exampleCosts.length);
  });

  it("leaves unlinked nodes unpriced without borrowing example or retail values", () => {
    const row = { id: "1", name: "Firewall", detail: "", monthly: 0 };
    const draft = hubCharges([row]);
    expect(draft.missing).toEqual(chargeTargets);
    expect(draft.unmatched).toEqual([row]);
    const actual = hubCharges([{ ...row, target: "firewall" }]);
    expect(actual.costs.get("firewall")).toBe(0);
    expect(actual.costs.get("vpn")).toBeNull();
    expect(actual.missing).not.toContain("firewall");
  });

  it("sums multiple charges only once, following each line to the new node when reassigned", () => {
    const a: HubCostLine = { id: "a", name: "", detail: "", monthly: 11.25, target: "sqlPe" };
    const b: HubCostLine = { ...a, id: "b", monthly: 2.75 };
    expect(hubCharges([a, b]).costs.get("sqlPe")).toBe(14);
    const moved = hubCharges([a, { ...b, target: "blobPe" }]);
    expect(moved.costs.get("sqlPe")).toBe(11.25);
    expect(moved.costs.get("blobPe")).toBe(2.75);
    expect(moved.subtotal).toBe(14);
  });

  it("never reports an incomplete per-service price as a complete one", () => {
    const item: HubCostLine = { id: "1", name: "", detail: "", monthly: 10, target: "vpn" };
    for (const monthly of [null, -1, Infinity, NaN]) {
      const actual = hubCharges([item, { ...item, id: "2", monthly }]);
      expect(actual.costs.get("vpn")).toBeNull();
      expect(actual.subtotal).toBe(0);
    }
  });
});
