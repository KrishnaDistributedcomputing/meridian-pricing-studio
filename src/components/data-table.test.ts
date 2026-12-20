import { describe, expect, it } from "vitest";
import { compareValues, pageCount, sortRows, type Sorters } from "./data-table";

type Row = { name: string; monthly: number | null; updated: string };
const rows: Row[] = [
  { name: "Sheet 10", monthly: 50, updated: "2026-12-01" },
  { name: "sheet 2", monthly: null, updated: "2026-12-03" },
  { name: "Sheet 1", monthly: 200, updated: "2026-12-02" },
  { name: "Alpha", monthly: 50, updated: "2026-11-30" },
];
const sorters: Sorters<Row> = { name: (row) => row.name, monthly: (row) => row.monthly, updated: (row) => row.updated };

describe("table sorting and paging", () => {
  it("sorts text naturally and case-insensitively", () => {
    expect(sortRows(rows, sorters, { key: "name", dir: "asc" }).map((row) => row.name)).toEqual(["Alpha", "Sheet 1", "sheet 2", "Sheet 10"]);
  });

  it("sorts numbers, keeps ties in their original order, and puts empty values last both ways", () => {
    expect(sortRows(rows, sorters, { key: "monthly", dir: "desc" }).map((row) => row.name)).toEqual(["Sheet 1", "Sheet 10", "Alpha", "sheet 2"]);
    expect(sortRows(rows, sorters, { key: "monthly", dir: "asc" }).map((row) => row.name)).toEqual(["Sheet 10", "Alpha", "Sheet 1", "sheet 2"]);
  });

  it("leaves the original order alone without a sort, and never changes the input", () => {
    const copy = [...rows];
    expect(sortRows(rows, sorters, null)).toEqual(rows);
    sortRows(rows, sorters, { key: "updated", dir: "desc" });
    expect(rows).toEqual(copy);
  });

  it("compares dates and counts pages", () => {
    expect(compareValues(new Date("2026-01-02"), new Date("2026-01-01"), "asc")).toBeGreaterThan(0);
    expect(pageCount(0, 25)).toBe(1);
    expect(pageCount(25, 25)).toBe(1);
    expect(pageCount(26, 25)).toBe(2);
  });
});

describe("toCsv", () => {
  it("exports the chosen columns with quoting and formula guarding", async () => {
    const { toCsv } = await import("./data-table");
    const rows = [{ name: 'Web, "prod"', cost: 12.5, at: new Date("2026-01-02T03:04:05Z") }, { name: "=SUM(A1)", cost: null, at: null }];
    const sorters = { name: (r: (typeof rows)[number]) => r.name, cost: (r: (typeof rows)[number]) => r.cost, at: (r: (typeof rows)[number]) => r.at };
    expect(toCsv(rows, sorters, { name: "Name", cost: "Monthly", at: "When", missing: "Ignored" })).toBe(
      'Name,Monthly,When\r\n"Web, ""prod""",12.5,2026-01-02T03:04:05.000Z\r\n\'=SUM(A1),,\r\n',
    );
  });
});
