import { describe, expect, it } from "vitest";
import { readBudget } from "../../../scripts/hub-demo/budget";
import { catalog, designBudget } from "./catalog";

const sheets = () => {
  const models = catalog.map(entry => designBudget(entry.id));
  return [
    [["", "Select a design ID", "canada-dr"]],
    [["", "Design ID", "Owner", "Cost centre", "Environment"],
      ...models.map(model => ["", model.id, model.owner, model.costCenter, model.environment])],
    [["", "Design ID", "Component", "Cost item", "Sample", "Override", "Budget"],
      ...models.flatMap(model => model.lines.map(line => ["", model.id, line.component, line.role, String(line.monthly), "", "9999"])).reverse()],
  ];
};

describe("companion architecture workbook", () => {
  it("loads by ID and role even after sorting, honours zero and ignores cached totals", () => {
    const grids = sheets();
    grids[1][1][2] = "Finance";
    grids[2][1][5] = "0";
    const file = readBudget(grids, "Example.xlsx")!;
    const row = grids[2][1];
    const next = grids[2][2];
    expect(file.data[row[1]].amounts[row[3]]).toBe("0");
    expect(file.data[next[1]].amounts[next[3]]).toBe(next[4]);
    expect(file.data[grids[1][1][1]].tags.owner).toBe("Finance");
    expect(file.selected).toBe("canada-dr");
    expect(file.overrides).toBe(1);
  });
  it("rejects invalid, duplicate or missing lines without treating normal PAYG exports as budgets", () => {
    expect(readBudget([[["Service type", "Monthly cost"]]], "Estimate.xlsx")).toBeUndefined();
    const grids = sheets();
    grids[2][1][5] = "-2";
    expect(() => readBudget(grids, "Negative")).toThrow();
    grids[2].shift();
    expect(() => readBudget(grids, "Missing headers")).toThrow();
    const more = sheets();
    more[2].push(more[2][1]);
    expect(() => readBudget(more, "Duplicate")).toThrow();
    more[2].splice(-2, 2);
    expect(() => readBudget(more, "Missing")).toThrow();
  });
});
