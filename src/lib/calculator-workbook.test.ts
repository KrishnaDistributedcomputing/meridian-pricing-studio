import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import type { CalculatorPlan } from "./calculator-builder";
import { compare, selectedScenario } from "./calculator/comparison";
import type { Comparison, QuoteState } from "./calculator/types";
import { buildCalculatorWorkbook, buildPlanningQuote } from "./calculator-workbook";

const plan: CalculatorPlan = {
  name: "Québec migration", currency: "CAD",
  lines: [
    {
      service: "Virtual Machines", role: "API", sku: "Standard_D4s_v5", region: "Canada Central", quantity: 2,
      settings: [{ label: "Hours per month", value: 730 }, { label: "OS", value: "Windows" }], notes: "=1+1",
    },
    {
      service: "Managed Disks", role: "@Data", sku: "P20", region: "Canada East", quantity: 4,
      settings: [{ label: "Operations", value: 0 }], notes: "",
    },
  ],
};

describe("calculator input workbook", () => {
  const book = new ExcelJS.Workbook();
  beforeAll(async () => {
    const bytes = await buildCalculatorWorkbook(plan);
    await book.xlsx.load(Uint8Array.from(bytes).buffer);
  });

  it("preserves service identities, configuration and numeric values across both sheets", () => {
    expect(book.worksheets.map((tab) => tab.name)).toEqual(["Costing", "Configuration"]);
    const [cost, config] = book.worksheets;
    expect(cost.getCell("A1").text).toContain("Québec migration");
    expect(cost.getCell("A2").hyperlink).toBe("https://azure.microsoft.com/en-us/pricing/calculator/");
    expect(cost.getCell("G4").text).toContain("CAD");
    expect(cost.getCell("D5").value).toBe("Standard_D4s_v5");
    expect(cost.getCell("F5").value).toBe(2);
    expect(config.getCell("E7").value).toBe("Hours per month");
    expect(config.getCell("F7").value).toBe(730);
    expect(config.getCell("A10").value).toBe(2);
    expect(config.getCell("D10").value).toBe("P20");
    expect(config.getCell("F12").value).toBe(0);
  });

  it("leaves costs blank and requires numeric input for both costs on every line before totaling", () => {
    const cost = book.worksheets[0];
    for (const ref of ["G5", "H5", "G6", "H6"]) {
      expect(cost.getCell(ref).value).toBeNull();
      expect(cost.getCell(ref).dataValidation.operator).toBe("greaterThanOrEqual");
    }
    expect(cost.getCell("G7").formula).toBe('IF(COUNT(G5:H6)=4,SUM(G5:G6),"")');
    expect(cost.getCell("H7").formula).toBe('IF(COUNT(G5:H6)=4,SUM(H5:H6),"")');
  });

  it("keeps user-entered text literal and does not create a formula", () => {
    const config = book.worksheets[1];
    expect(config.getCell("F9").value).toBe("=1+1");
    expect(config.getCell("F9").formula).toBeUndefined();
    expect(config.getCell("C10").value).toBe("@Data");
  });

  it("rejects an empty estimate", async () => {
    await expect(buildCalculatorWorkbook({ ...plan, lines: [] })).rejects.toThrow("Add a service");
  });
});

describe("optional network diagram", () => {
  type Canvas = NonNullable<CalculatorPlan["canvas"]>;
  const services = [
    { id: "s1", name: "=API", x: 0, y: 110.5 },
    { id: "s2", name: "Data disk", x: 310, y: 80 },
  ];
  const networks: Canvas["networks"] = [
    { id: "n1", kind: "vnet", name: "Production", region: "canadacentral", cidr: "10.42.0.0/16", x: 0, y: 0 },
    { id: "n2", kind: "subnet", name: "Private", region: "canadacentral", cidr: "10.42.1.0/24", parentId: "n1", x: 35, y: 70 },
  ];

  async function open(canvas: Canvas) {
    const book = new ExcelJS.Workbook();
    const bytes = await buildCalculatorWorkbook({ ...plan, canvas });
    await book.xlsx.load(Uint8Array.from(bytes).buffer);
    return book;
  }

  it("leaves the workbook unchanged for a service-only canvas", async () => {
    const book = await open({ services, networks: [], edges: [] });
    expect(book.worksheets.map(tab => tab.name)).toEqual(["Costing", "Configuration"]);
  });

  it("exports the network hierarchy, coordinates and existing service lines without adding costs", async () => {
    const book = await open({ services, networks, edges: [] });
    const tab = book.getWorksheet("Network diagram")!;
    expect(tab.getCell("A1").text).toBe("Québec migration    /    Network diagram");
    expect(tab.getCell("A3").text).toContain("Logical planning only");
    expect(tab.getCell("A3").text).toContain("add no charges");
    expect(tab.getCell("B5").value).toBe("VNet");
    expect(tab.getCell("F5").value).toBe("10.42.0.0/16");
    expect(tab.getCell("B6").value).toBe("Subnet");
    expect(tab.getCell("E6").value).toBe("Canada Central");
    expect(tab.getCell("F6").value).toBe("10.42.1.0/24");
    expect(tab.getCell("G6").value).toBe("Production");
    expect(tab.getCell("H6").value).toBe("n1");
    expect(tab.getCell("I6").value).toBe(35);
    expect(tab.getCell("C7").value).toBe("=API");
    expect(tab.getCell("D7").value).toBe("s1");
    expect(tab.getCell("I7").value).toBe(0);
    expect(tab.getCell("J7").value).toBe(110.5);
    expect(tab.getCell("E8").value).toBe("Canada East");
    expect(tab.getCell("K8").value).toBe(2);
    tab.eachRow(row => row.eachCell(cell => expect(cell.formula).toBeUndefined()));
    const cost = book.getWorksheet("Costing")!;
    expect(cost.rowCount).toBe(7);
    expect(cost.getCell("G7").formula).toBe('IF(COUNT(G5:H6)=4,SUM(G5:G6),"")');
    expect(cost.getCell("H7").formula).toBe('IF(COUNT(G5:H6)=4,SUM(H5:H6),"")');
  });

  it("retains directional connections and literal names even without network boxes", async () => {
    const edges = [{ from: "s1", to: "s2" }, { from: "s2", to: "s1" }];
    const book = await open({ services, networks: [], edges });
    const tab = book.getWorksheet("Network diagram")!;
    expect(tab.getCell("C7").value).toBe("=API → Data disk");
    expect(tab.getCell("C7").formula).toBeUndefined();
    expect(tab.getCell("L7").value).toBe("s1");
    expect(tab.getCell("M7").value).toBe("s2");
    expect(tab.getCell("L8").value).toBe("s2");
    expect(tab.getCell("M8").value).toBe("s1");
  });
});

describe("architecture workbook", () => {
  const terms = { customer: "=1+2", agreement: "EA", discountPct: 10, discountCommitments: false };
  const machine: QuoteState = { quote: {
    currency: "CAD", source: "live", fetchedAt: "2026-12-01T12:00:00Z",
    parts: [{ label: "Compute", payg: 100, flexible: true, ri1: 70, sp1: 80, sp3: 60 }],
  } };
  const disk: QuoteState = { quote: {
    currency: "CAD", source: "stale", fetchedAt: "2026-11-02T12:00:00Z", parts: [{ label: "Disk", payg: 20 }],
  } };
  const comparison = compare([machine, disk], terms, plan.currency);

  async function open(data: Comparison) {
    const workbook = new ExcelJS.Workbook();
    const bytes = await buildCalculatorWorkbook(plan, data);
    await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
    return workbook.worksheets;
  }

  it("guides the user through the five options and separates projections from confirmed costs", async () => {
    const [guide, summary, details, costs, configuration] = await open(comparison);
    expect([guide, summary, details, costs, configuration].map((s) => s.name)).toEqual(["Guide", "Comparison", "By service", "Costing", "Configuration"]);
    expect(guide.getCell("C5").text).toContain("CAD");
    expect(guide.getCell("C6").text).toContain("10% off PAYG charges only");
    expect(guide.getCell("C6").formula).toBeUndefined();
    expect(guide.getCell("C7").text).toContain("Canada Central");
    expect(summary.getCell("A3").text).toContain("=1+2");
    expect(summary.getCell("A3").formula).toBeUndefined();
    expect(summary.getCell("A11").text).toContain("stale");
    expect([5, 6, 7, 8, 9].map((r) => summary.getCell("D" + r).value)).toEqual([108, 88, "—", 98, 78]);
    expect(summary.getCell("E6").value).toBe(1056);
    expect(summary.getCell("F6").value).toBe(20);
    expect(summary.getCell("G7").value).toBe("Term unavailable");
    expect(details.getCell("H6").text).toContain("1 of 1");
    expect(details.getCell("F7").value).toBe("—");
    expect(details.getCell("F11").value).toBe(18);
    expect(details.getCell("H11").value).toBe("PAYG only");
    expect(details.getCell("I11").text).toContain("stale · 2026-11-02");
    expect(costs.getCell("G5").value).toBeNull();
    expect(costs.getCell("G7").formula).toContain("COUNT");
    expect(configuration.getCell("D5").value).toBe("Standard_D4s_v5");
  });

  it("leaves totals unavailable if an input is missing and preserves the reason literally", async () => {
    const [, summary, details] = await open(compare(
      [machine, { error: "=meter unavailable" }], { ...terms, discountCommitments: true }, plan.currency,
    ));
    expect(summary.getCell("A3").text).toContain("PAYG and commitments");
    expect(summary.getCell("D5").value).toBe("—");
    expect(summary.getCell("G5").value).toBe("Unpriced lines");
    expect(details.getCell("F5").value).toBe(90);
    expect(details.getCell("F10").value).toBe("—");
    expect(details.getCell("I10").text).toBe("=meter unavailable");
    expect(details.getCell("I10").formula).toBeUndefined();
  });

  it("marks uncovered parts in a mixed portfolio and shows higher costs as negative savings", async () => {
    const other: QuoteState = { quote: {
      currency: "CAD", source: "cache", fetchedAt: "2026-12-01", parts: [{ label: "Capacity", payg: 20, flexible: true, ri3: 19 }],
    } };
    const [, summary, details] = await open(compare([machine, other], terms, plan.currency));
    expect(summary.getCell("G6").text).toBe("1 of 2 eligible parts");
    expect(summary.getCell("F7").value).toBe(-1);
    expect(details.getCell("H11").text).toBe("Term unavailable · PAYG used");
    expect(details.getCell("F11").value).toBe(18);
    expect(details.getCell("F12").value).toBe(19);
  });

  function workbookModel(applyDiscount = false): Comparison {
    const quote = { currency: "CAD", source: "workbook" as const, fetchedAt: "" };
    const states = [
      { quote: { ...quote, parts: [{ label: "Compute", payg: 100, ri1: 70, sp3: 54, flexible: true }] } },
      { quote: { ...quote, parts: [{ label: "Disk", payg: 20, ri1: 20, flexible: true }] } },
    ];
    const effective = { ...terms, discountPct: applyDiscount ? 10 : 0, discountCommitments: true };
    return {
      ...compare(states, effective, plan.currency),
      basis: { files: { payg: "=base.xlsx", "ri-1": "Reservation.xlsx", "sp-3": "Partial.xlsx" }, applyDiscount },
    };
  }

  it("quotes complete workbook scenarios without exposing source names", async () => {
    const result = workbookModel(true);
    await expect(buildPlanningQuote(plan, result, "sp-3")).rejects.toThrow();
    const bytes = await buildPlanningQuote(plan, result, "ri-1");
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Uint8Array.from(bytes).buffer);
    const [quote] = book.worksheets;
    expect(quote.getCell("H7").value).toBe(81);
    expect(quote.getCell("F4").text).toBe("Copies");
    expect(quote.getCell("A3").text).toContain("Imported Azure Pricing Calculator");
    quote.eachRow(row => row.eachCell(cell => expect(cell.text).not.toMatch(/\.xlsx|10%/)));
  });

  it("attributes imported rates by scenario and preserves the calculator prices by default", async () => {
    const [guide, summary, details, costs, configuration] = await open(workbookModel());
    expect(guide.getCell("A3").text).toContain("imported Azure Pricing Calculator");
    expect(guide.getCell("C6").text).toContain("no additional discount");
    expect(guide.getCell("C10").text).toContain("upfront charge divided by 12 or 36");
    expect(summary.getCell("C4").text).toBe("Source / month");
    expect(summary.getCell("D5").value).toBe(120);
    expect(summary.getCell("D6").value).toBe(90);
    expect(summary.getCell("F6").value).toBe(30);
    expect(summary.getCell("G6").text).toBe("2 of 2 lines");
    expect(details.getCell("I5").value).toBe("=base.xlsx");
    expect(details.getCell("I5").formula).toBeUndefined();
    expect(details.getCell("I6").value).toBe("Reservation.xlsx");
    expect(costs.getCell("G5").value).toBeNull();
    expect(costs.getCell("F4").text).toBe("Copies");
    expect(configuration.getCell("E6").text).toBe("Copies");
    expect(configuration.getCell("A3").text).toContain("original Azure Pricing Calculator");
    for (const sheet of [guide, summary, details]) {
      sheet.eachRow((row) => row.eachCell((cell) => expect(cell.text).not.toMatch(/retail|730 commitment|PAYG used/i)));
    }
  });

  it("withholds incomplete workbook totals without filling gaps with PAYG or silent discounts", async () => {
    const [, summary, details] = await open(workbookModel(true));
    expect(summary.getCell("A3").text).toContain("Additional discount of 10% on PAYG and commitments");
    expect(summary.getCell("C6").value).toBe(90);
    expect(summary.getCell("D6").value).toBe(81);
    expect(summary.getCell("D7").value).toBe("—");
    expect(summary.getCell("G7").value).toBe("No export");
    expect(summary.getCell("G9").value).toBe("1 of 2 lines");
    expect(summary.getCell("D9").value).toBe("—");
    expect(details.getCell("F9").value).toBeCloseTo(48.6);
    expect(details.getCell("H14").text).toBe("Missing line");
    expect(details.getCell("F14").value).toBe("—");
  });

  it("links the optional outcome projection to actual PAYG without changing the confirmed cost sheet", async () => {
    const model = { unit: "=order", fixedPct: 50, upfront: 100, target: 1000, startPct: 0, rampMonths: 2, successPct: 80, value: 2 };
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Uint8Array.from(await buildCalculatorWorkbook(plan, workbookModel(), model)).buffer);
    const sheet = book.getWorksheet("Outcomes")!;
    expect(sheet.getCell("D5").value).toBe(160);
    expect(sheet.getCell("E5").value).toBe(220);
    expect(sheet.getCell("F16").value).toBe(1480);
    expect(sheet.getCell("G16").value).toBe(1540);
    expect(sheet.getCell("D17").value).toBe("=order");
    expect(sheet.getCell("D17").formula).toBeUndefined();
    expect(book.getWorksheet("Costing")!.getCell("G5").value).toBeNull();
    await expect(buildCalculatorWorkbook(plan, undefined, model)).rejects.toThrow(/outcome/);
  });

  it("rejects comparisons for the wrong currency or number of lines", async () => {
    await expect(buildCalculatorWorkbook({ ...plan, currency: "USD" }, comparison)).rejects.toThrow(/refresh pricing/i);
    await expect(buildCalculatorWorkbook({ ...plan, lines: [plan.lines[0]] }, comparison)).rejects.toThrow(/refresh pricing/i);
  });
});


describe("selected calculator quote", () => {
  const terms = { customer: "Field Services", agreement: "Private agreement", discountPct: 10, discountCommitments: false };
  const machine: QuoteState = {quote:{currency:"CAD",source:"live", fetchedAt:"2026-12-01", parts:[
    {label:"VM",payg:100,flexible:true,ri1:70},
    {label:"OS",payg:10},
  ]}};
  const disk: QuoteState = {quote:{currency:"CAD",source:"cache",fetchedAt:"2026-12-02",parts:[{label:"Disk",payg:20}]}};
  const data = compare([machine,disk], terms, "CAD");

  it("keeps the term while pending and requires confirmation when only PAYG remains", async () => {
    expect(selectedScenario(compare([{},disk],terms,"CAD"),"ri-1").model).toBe("ri-1");
    expect(selectedScenario(data,"ri-1").monthly).toBe(97);
    expect(selectedScenario(data,"ri-3").model).toBe("payg");
    await expect(buildPlanningQuote(plan,data,"ri-3")).rejects.toThrow();
    await expect(buildPlanningQuote(plan,compare([{},disk],terms,"CAD"),"payg")).rejects.toThrow();
    await expect(buildPlanningQuote({...plan, currency:"USD"},data,"payg")).rejects.toThrow();
    await expect(buildPlanningQuote(plan,compare([machine,{quote:{...disk.quote!, source:"stale"}}],terms,"CAD"),"payg")).rejects.toThrow(/stale/);
    const book = new ExcelJS.Workbook();
    const bytes = await buildCalculatorWorkbook(plan,data,undefined,"ri-1");
    await book.xlsx.load(Uint8Array.from(bytes).buffer);
    expect(book.getWorksheet("Comparison")!.getCell("A3").text).toContain("1-year reservation");
  });

  it("exports only the selected net amounts, including mixed term coverage, without private inputs", async () => {
    const book = new ExcelJS.Workbook();
    const bytes = await buildPlanningQuote(plan,data,"ri-1");
    await book.xlsx.load(Uint8Array.from(bytes).buffer);
    expect(book.worksheets).toHaveLength(1);
    const [tab] = book.worksheets;
    expect(tab.getCell("A1").text).toContain("CAD");
    expect(tab.getCell("A3").text).toContain(terms.customer);
    expect(tab.getCell("G5").text).toContain("1-year reservation + PAYG");
    expect(tab.getCell("G6").text).toContain("Pay as you go");
    expect(tab.getCell("H5").value).toBe(79);
    expect(tab.getCell("H6").value).toBe(18);
    expect(tab.getCell("H7").value).toBe(97);
    expect(tab.getCell("A8").text).toContain("planning estimate");
    expect(tab.getCell("A10").text).toContain("2026-12-01 to 2026-12-02");
    tab.eachRow(row => row.eachCell(cell => {
      expect(cell.formula).toBeUndefined();
      expect(cell.text).not.toMatch(/Private agreement|10%|=1[+]1/);
    }));
  });
});
