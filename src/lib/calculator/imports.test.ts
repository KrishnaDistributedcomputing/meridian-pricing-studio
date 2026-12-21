import { describe, expect, it } from "vitest";
import { newDraft } from "../calculator-builder";
import type { ParsedLine } from "../estimates/parser";
import { compare } from "./comparison";
import { importedLine, importedPrice, prepareBook, sourceServices, type SourceBook } from "./imports";

function line(name: string, monthly: string, upfront = "0"): ParsedLine {
  return {
    lineOrder: 1, service: "Virtual Machines", label: name + " — Windows Server", region: "Canada Central",
    sku: "Standard_D4s_v5", quantity: "4", usage: "730 hours", licensing: "", term: "", meterIds: [], rates: {},
    monthlyCost: monthly, upfrontCost: upfront, originalSettings: { "Custom name": name },
  };
}
function book(...lines: ParsedLine[]): SourceBook {
  return { name: "Example", fileName: "example.xlsx", currency: "CAD", lines, createdUtc: null, monthlyTotal: null,
    upfrontTotal: null, agreement: "EA" };
}
const original = book(line("Front", "300"), line("Back", "50"));
const terms = { customer: "", agreement: "As exported", discountPct: 0, discountCommitments: false };

describe("Azure Calculator modeling", () => {
  it("aligns reordered services by name and amortizes the full upfront cost once per copy", () => {
    const match = prepareBook("ri-3", book(line("Back", "11"), line("Front", "10", "3600")), original);
    if (typeof match === "string") throw Error(match);
    const books = { payg: original, "ri-3": match };
    const work = newDraft(sourceServices(original)[0], "");
    work.quantity = "2";
    const data = compare([importedPrice(books, work)], terms, "CAD");
    expect(data.scenarios.map((s) => s.monthly)).toEqual([600, null, 220, null, null]);
    expect(importedLine(books, work)).toMatchObject({ sku: "Standard_D4s_v5", quantity: 2, region: "Canada Central", role: "Front" });
    expect(original.lines[0].monthlyCost).toBe("300");
  });

  it("keeps a genuine zero and leaves an absent alternative unavailable", () => {
    const input = book(line("App", "0"));
    const state = importedPrice({ payg: input }, newDraft(sourceServices(input)[0], ""));
    expect(compare([state], terms, "CAD").scenarios.map((s) => s.monthly)).toEqual([0, null, null, null, null]);
  });

  it("discounts explicitly PAYG rows within a mixed export using the price in that export", () => {
    const mixed = book({ ...line("Front", "10", "1200"), term: "1 Year reservation" },
      { ...line("Back", "45"), term: "Pay as you go" });
    const matched = prepareBook("ri-1", mixed, original);
    if (typeof matched === "string") throw Error(matched);
    const books = { payg: original, "ri-1": matched };
    const states = sourceServices(original).map((s) => importedPrice(books, newDraft(s, "")));
    const data = compare(states, { ...terms, discountPct: 10 }, "CAD");
    expect(data.scenarios[1]).toMatchObject({ list: 155, monthly: 150.5, covered: 2 });
    expect(data.lines[1].scenarios[1].monthly).toBe(40.5);
    const partial = [states[0], importedPrice({ payg: original }, newDraft(sourceServices(original)[1], ""))];
    expect(compare(partial, terms, "CAD").scenarios[1].monthly).toBeNull();
    expect(prepareBook("ri-1", { ...mixed, upfrontTotal: "1250" }, original)).toMatch(/upfront/);
    expect(prepareBook("ri-1", book(mixed.lines[0], { ...mixed.lines[1], upfrontCost: "40" }), original)).toMatch(/PAYG/);
  });

  it("refuses currencies, quantities and configurations that do not match", () => {
    for (const mismatch of [{ sku: "D8s" }, { region: "Canada East" }, { quantity: "2" }, { usage: "365 hours" }]) {
      expect(prepareBook("sp-1", book({ ...original.lines[0], ...mismatch }, original.lines[1]), original)).toMatch(/No exact/);
    }
    expect(prepareBook("ri-1", { ...original, currency: "USD" }, original)).toMatch(/currency/);
    expect(prepareBook("ri-1", book(original.lines[0]), original)).toMatch(/number/);
  });

  it("never guesses the order of duplicate Azure lines", () => {
    const ambiguous = book(line("A", "1"), line("A", "2"));
    expect(prepareBook("ri-3", ambiguous, ambiguous)).toMatch(/unique/);
  });

  it("requires a priced PAYG workbook before comparison and never drops prepaid amounts", () => {
    expect(prepareBook("ri-1", original)).toMatch(/PAYG/);
    expect(prepareBook("payg", book(line("Reserved", "0", "1234")))).toMatch(/upfront/);
    expect(prepareBook("payg", book({ ...original.lines[0], monthlyCost: null }))).toMatch(/monthly/);
  });
});

describe("workbook comparison integrity", () => {
  it("checks description-only sizing but permits the purchase option to change", () => {
    const row = { ...line("App", "300"), sku: "", usage: "", quantity: null };
    const baseline = book({ ...row, label: "App — D4s v5, 730 hours, pay as you go" });
    const option = book({ ...row, label: "App — D4s v5, 730 hours, 3-year reservation" });
    expect(prepareBook("ri-3", option, baseline)).toEqual(option);
    for (const label of ["App — D8s v5, 730 hours", "App — D4s v5, 365 hours"]) {
      expect(prepareBook("ri-3", book({ ...row, label }), baseline)).toMatch(/No exact/);
    }
  });

  it("rejects explicitly different terms without interpreting a workload name as a term", () => {
    const row = line("Three-year reservation analysis", "150");
    expect(prepareBook("payg", book(row))).toEqual(book(row));
    expect(prepareBook("sp-1", book({ ...row, term: "Pay as you go" }), book(row))).toMatch(/PAYG/);
    const reserved = book({ ...row, term: "1 Year Reserved Instance" });
    expect(prepareBook("payg", reserved)).toMatch(/commitment/);
    expect(prepareBook("ri-3", reserved, book(row))).toMatch(/commitment/);
    expect(prepareBook("sp-1", reserved, book(row))).toMatch(/commitment/);
    expect(prepareBook("ri-1", reserved, book(row))).toEqual(reserved);
    const savings = book({ ...row, label: row.label + ", 3 year savings plan" });
    expect(prepareBook("ri-3", savings, book(row))).toMatch(/commitment/);
    expect(prepareBook("sp-1", savings, book(row))).toMatch(/commitment/);
    expect(prepareBook("sp-3", savings, book(row))).toEqual(savings);
  });

  it("refuses nondecimal, invalid and unallocated amounts", () => {
    for (const monthlyCost of ["0x10", "1e300", "-5", "1,000", " ", "10000000000000000000"]) {
      expect(prepareBook("payg", book({ ...original.lines[0], monthlyCost }))).toMatch(/monthly/);
    }
    expect(prepareBook("payg", book({ ...original.lines[0], quantity: "-2" }))).toMatch(/quantity/);
    expect(prepareBook("ri-3", { ...original, upfrontTotal: "100" }, original)).toMatch(/upfront/);
    expect(prepareBook("payg", { ...original, monthlyTotal: "-1" })).toMatch(/totals/);
  });
});
