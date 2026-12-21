import { describe, expect, it } from "vitest";
import { templateDrafts } from "../templates";
import { catalog } from "./catalog";
import { operations } from "./operations";

describe("architecture operational reviews", () => {
  it("covers every design except the independently documented serverless walkthrough", () => {
    const ids = catalog.map(item => item.id).filter(id => id !== "serverless-api");
    expect(Object.keys(operations).sort()).toEqual(ids.sort());
    const seen = new Set<string>();
    for (const id of ids) {
      for (const topic of ["security", "storage", "ha", "dr"] as const) {
        const note = operations[id][topic];
        expect(note.trim(), id + " " + topic).toBeTruthy();
        expect(seen.has(note), id + " " + topic).toBe(false);
        seen.add(note);
      }
    }
  });

  it("matches the quoted storage scope, including regional versus local recovery", () => {
    for (const [id, review] of Object.entries(operations)) {
      const { drafts } = templateDrafts(id, "")!;
      for (const row of drafts) {
        if (row.kind !== "storage" && row.productName !== "Files v2") continue;
        const gb = Number(row.gb ?? row.usage);
        const capacity = gb % 1000 === 0 ? gb / 1000 + " TB" : gb.toLocaleString("en-US") + " GB";
        const gbLabel = gb.toLocaleString("en-US") + " GB";
        const tier = row.kind === "storage" ? row.access + " " + row.redundancy : row.skuEquals;
        expect(review.storage.includes(capacity) || review.storage.includes(gbLabel), id + " " + row.role).toBe(true);
        expect(review.storage, id + " " + row.role).toContain(tier);
      }
    }
  });

  it("keeps recovery capacity separate from a transfer allowance", () => {
    const remote = templateDrafts("data-platform", "")!.drafts.filter(draft => draft.destination === "Canada East" || draft.region === "canadaeast");
    expect(remote).toMatchObject([{ kind: "bandwidth", gb: 1000 }]);
    expect(operations["data-platform"].dr).toContain("1 TB transfer to the backup region");
    const standby = templateDrafts("canada-dr", "")!.drafts.filter(draft => draft.region === "canadaeast");
    expect(standby).toMatchObject([{ kind: "vm", quantity: 2 }, { serviceName: "SQL Database", skuEquals: "2 vCore" }]);
    expect(operations["canada-dr"].ha).toContain("two-vCore SQL standby");
  });
});
