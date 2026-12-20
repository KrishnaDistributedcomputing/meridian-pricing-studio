import { describe, expect, it } from "vitest";
import { readBudget } from "../../../scripts/hub-demo/budget";
import { catalog, designBudget } from "./catalog";
import { budgetRows, costCsv, sum } from "./costs";

const sheets = () => {
  const models = catalog.map(entry => designBudget(entry.id));
  return [
    [["", "Select a design ID", "canada-dr"]],
    [["", "Design ID", "Owner", "Cost centre", "Environment"],
      ...models.map(model => ["", model.id, model.owner, model.costCenter, model.environment])],
    [["", "Design ID", "Component", "Cost item", "Sample", "Override", "Budget"],
      ...models.flatMap(model => model.lines.map(line => ["", model.id, line.component, line.role, line.monthly.toFixed(2), "", "9999"])).reverse()],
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
  it("preserves all eight original API amounts, names and overrides without adding host storage", () => {
    const id = "serverless-api";
    const grids = sheets();
    const design = designBudget(id);
    const original = [
      ["API Management", "API Management Consumption (50M calls)", "175", "0"],
      ["Azure Functions", "Functions execution time (6M GB-s)", "95", ""],
      ["Azure Functions", "Functions executions (50M)", "10", ""],
      ["Event Hubs", "Event Hubs Standard (2 throughput units)", "45", ""],
      ["Event Hubs", "Event Hubs ingress (500M events)", "15", "42.12"],
      ["Cosmos DB", "Operational data, Cosmos DB 2000 RU/s", "120", ""],
      ["Cosmos DB", "Operational data, Cosmos DB storage 100 GB", "25", ""],
      ["Log Analytics", "Log Analytics ingestion (50 GB)", "125", ""],
    ];
    grids[2] = grids[2].filter(row => row[1] !== id);
    grids[2].push(...original.map(row => ["", id, ...row, "9999"]).reverse());
    const plan = readBudget(grids, "Original.xlsx")!;
    expect(plan.overrides).toBe(2);
    const rows = budgetRows(design, {}, plan.data[id].amounts);
    expect(rows.map(r => r.name)).toEqual(original.map(r => r[1]));
    expect(rows.map(r => r.monthly)).toEqual([0, 95, 10, 45, 42.12, 120, 25, 125]);
    expect(rows.map(r => r.node)).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
    expect(sum(rows)).toBeCloseTo(462.12);
    const csv = costCsv(rows, id, design, "USD", plan.name);
    expect(csv).toContain("Event Hubs ingress (500M events)");
    expect(csv).not.toContain("Functions host storage");
    const revised = budgetRows(design, { "Event Hubs ingress (500M events)": "12.03" }, plan.data[id].amounts);
    expect(revised[4].monthly).toBe(12.03);
    // Neither a mixture of the two formats nor a silently dropped line is accepted.
    grids[2].at(-1)![3] = "API Management Consumption";
    expect(() => readBudget(grids, "Mixed.xlsx")).toThrow();
    grids[2].pop();
    expect(() => readBudget(grids, "Missing.xlsx")).toThrow();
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
