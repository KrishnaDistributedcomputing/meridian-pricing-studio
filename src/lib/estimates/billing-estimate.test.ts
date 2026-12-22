import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { billingChange, billingCsv, billingEstimate } from "./billing-estimate";
import { readBillingWorkbook } from "./demo-import";
import { parseBillingWorkbook } from "./parser-core";

function example(currency = "CAD") {
  return {name:"Your Estimate", formats:[], rows:[
    ["Currency", currency],
    ["Service type","Region","Description","Estimated monthly cost","Estimated upfront cost"],
    ["Virtual Machines","Canada Central","Linux","200.005","0"],
    ["Microsoft Fabric","East US","Capacity","10.005","500"],
    ["Support","","Developer","29","0"],
    ["Total","","","239.01","500"],
  ]};
}

describe("Calculator billing estimates", () => {
  it("reads all services and support exactly once in the original currency", async () => {
    const book = new ExcelJS.Workbook();
    book.addWorksheet("Your Estimate").addRows(example().rows);
    book.addWorksheet("Instructions").addRow(["Instructions"]);
    const data = await readBillingWorkbook(new Uint8Array(await book.xlsx.writeBuffer()).buffer);
    const quote = billingEstimate(data, "USD");
    expect(quote).toMatchObject({currency:"CAD", monthlyTotal:"239.01", upfrontTotal:"500", currencyConfirmed:false});
    expect(quote.lines.map(l => l.service)).toEqual(["Virtual Machines","Microsoft Fabric","Support"]);
    const csv = billingCsv(quote);
    expect(csv).toContain("Source,Azure Pricing Calculator export");
    expect(csv).toContain("Total,,,239.01,500");
    expect(csv).not.toMatch(/AVD|retail|Reopen|https:/i);
  });

  it("recognizes the standard service category, sparse support and licensing footer", () => {
    const quote = parseBillingWorkbook([{name:"Your Estimate", formats:[], rows:[
      ["Currency","USD"],
      ["Service category","Service type","Custom name","Region","Description","Estimated monthly cost","Estimated upfront cost"],
      ["Networking","Application Gateway","","East US","WAF v2","$325.87","$0.00"],
      ["Support","Support","","","Developer","$29.00",""],
      ["Licensing program","Microsoft Customer Agreement"],
      ["Total","","","","","$354.87","$0.00"],
    ]}]);
    expect(quote.monthlyTotal).toBe("354.87");
    expect(quote.agreement).toBe("Microsoft Customer Agreement");
    expect(quote.lines[1]).toMatchObject({service:"Support", monthlyCost:"29.00",upfrontCost:"0"});
  });

  it("compares two exports without replacing the original or converting currencies", () => {
    const current = billingEstimate(parseBillingWorkbook([example()]), "");
    const changed = example();
    changed.rows[2][3] = "201.255";
    changed.rows[3][4] = "300";
    changed.rows[5][3] = "240.26";
    changed.rows[5][4] = "300";
    const next = billingEstimate(parseBillingWorkbook([changed]), "");
    expect(billingChange(current,next)).toEqual({monthly:"1.25",upfront:"-200"});
    expect(billingChange(current,billingEstimate(parseBillingWorkbook([example("USD")]),""))).toBeNull();
    expect(current.monthlyTotal).toBe("239.01");
  });

  it("requires an explicit currency decision for dollar symbols alone", () => {
    const sheet = example("");
    sheet.rows[2][3] = "$200.005";
    const quote = parseBillingWorkbook([sheet]);
    expect(() => billingEstimate(quote,"")).toThrow(/currency/);
    expect(() => billingEstimate(quote,"EUR")).toThrow(/currency/);
    expect(billingEstimate(quote,"CAD")).toMatchObject({currency:"CAD",currencyConfirmed:true});
  });

  it("rejects conflicting currencies, multiple estimates and ambiguous totals", () => {
    const sheet = example();
    sheet.rows[2][3] = "USD 200.005";
    expect(() => parseBillingWorkbook([sheet])).toThrow(/currenc/i);
    expect(() => parseBillingWorkbook([example(),example()])).toThrow(/one itemized/);
    const meta = example();
    meta.rows.unshift(["Monthly total","100"]);
    expect(() => parseBillingWorkbook([meta])).toThrow(/disagree/);
    const extra = example();
    extra.rows.push(extra.rows[5]);
    expect(() => parseBillingWorkbook([extra])).toThrow(/single total/);
  });

  it.each([[5,3,"239.02"],[5,4,"499"],[5,4,""],[2,3,""],[3,4,""],[4,3,"-29"],[4,3,""],[2,0,""]])(
    "rejects missing or unreconciled charges at row %i, column %i",
    (row,col,value) => {
      const sheet = example();
      sheet.rows[Number(row)][Number(col)] = String(value);
      expect(() => parseBillingWorkbook([sheet])).toThrow();
    });

  it("guards workbook labels when exporting a CSV", () => {
    const sheet = example();
    sheet.rows[2][2] = " =A1";
    const quote = billingEstimate(parseBillingWorkbook([sheet]),"");
    expect(billingCsv(quote)).toContain("'=A1");
  });
});
