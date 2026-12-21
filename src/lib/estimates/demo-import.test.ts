import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { checkDemoWorkbook, demoFileLimit, readDemoWorkbook } from "./demo-import";

async function example(currency = "USD", upfront: number | null = 0) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Your Estimate");
  if (currency) sheet.addRow(["Currency", currency]);
  sheet.addRow(["Service type", "Region", "Description", "Estimated monthly cost", "Estimated upfront cost"]);
  sheet.addRow(["Virtual Machines", "Canada Central", "D4s v5", "$200.00", upfront]);
  sheet.addRow(["Managed Disks", "Canada Central", "P10", "$25.85", upfront]);
  sheet.addRow(["Total", "", "", "$225.85", upfront == null ? null : upfront * 2]);
  return new Uint8Array(await book.xlsx.writeBuffer()).buffer;
}

describe("local calculator demo import", () => {
  it("reads an itemized workbook and checks the total without pricing or uploading", async () => {
    const quote = await readDemoWorkbook(await example());
    expect(quote.lines).toHaveLength(2);
    expect(quote.monthlyTotal).toBe("225.85");
    expect(checkDemoWorkbook(quote)).toBe("");
    expect(checkDemoWorkbook({ ...quote, monthlyTotal: "225.84" })).toMatch(/sum/);
    expect(checkDemoWorkbook({ ...quote, monthlyTotal: "0" })).toMatch(/positive/);
    const [vm, disk] = quote.lines;
    expect(checkDemoWorkbook({ ...quote, lines: [vm, {...disk, region: "East US"}] })).toMatch(/Canada Central/);
    expect(checkDemoWorkbook({ ...quote, lines: [vm, {...disk, service: "Azure OpenAI"}] })).toMatch(/separate/);
    expect(checkDemoWorkbook({ ...quote, lines: [{...vm, term: "1-year reservation"}, disk] })).toMatch(/pay-as-you-go/);
  });
  it("does not assign USD to ambiguous dollar symbols or convert CAD", async () => {
    for (const currency of ["", "CAD"]) {
      const quote = await readDemoWorkbook(await example(currency));
      expect(quote.currency).toBe(currency || null);
      expect(checkDemoWorkbook(quote)).toMatch(/USD/);
    }
  });
  it("requires an explicit zero upfront", async () => {
    for (const value of [null, 1]) expect(checkDemoWorkbook(await readDemoWorkbook(await example("USD", value)))).toMatch(/upfront/);
  });
  it("refuses corrupt or oversized files", async () => {
    await expect(readDemoWorkbook(new ArrayBuffer(20))).rejects.toThrow();
    await expect(readDemoWorkbook(new ArrayBuffer(demoFileLimit + 1))).rejects.toThrow(/smaller/);
  });
});
