import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import type { CalculatorPlan } from "./calculator-builder";
import { buildCalculatorWorkbook } from "./calculator-workbook";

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
