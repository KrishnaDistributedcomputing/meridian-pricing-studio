import { describe, expect, it } from "vitest";
import { estimate } from "../../../scripts/hub-demo/model";
import { readSheets, WorkbookError } from "../../../scripts/hub-demo/read-xlsx";

const file = new File([], "Example.xlsx");
const columns = ["Service type", "Estimated monthly cost", "Estimated upfront cost", "Purchase option"];
const parse = (monthly: string, upfront = "", term = "") =>
  estimate(file, [[columns, ["Application Gateway", monthly, upfront, term]]]);

describe("architecture library workbook import", () => {
  it("keeps unlabelled dollar charges ambiguous until the user confirms a currency", async () => {
    expect(await parse("$5,571.12034")).toMatchObject({ currency: "", dollar: true, total: 5571.12034 });
    expect(await parse("CAD $5,571.12034")).toMatchObject({ currency: "CAD", total: 5571.12034 });
    expect(await parse("EUR 5.571,12")).toMatchObject({ currency: "EUR", total: 5571.12 });
    expect(await parse("INR ₹0.01")).toMatchObject({ currency: "INR", total: 0.01 });
  });

  it("checks currency metadata through the last supported header row", async () => {
    const lead = Array.from({ length: 28 }, () => ["Estimate"]);
    const book = await estimate(file, [[...lead, ["Currency", "CAD"], columns, ["Storage", "18.42"]]]);
    expect(book.currency).toBe("CAD");
  });

  it("rejects conflicting currencies, ambiguous multiple estimates and mismatched totals", async () => {
    await expect(parse("CAD US$ 8.00")).rejects.toThrow(/mixes currencies/);
    await expect(estimate(file, [[columns, ["VM", "US$1"], ["Storage", "CA$2"]]])).rejects.toThrow(/mixes currencies/);
    await expect(estimate(file, [[columns], [columns]])).rejects.toThrow(/one estimate/);
    await expect(estimate(file, [[columns, ["VM", "8"], ["Total", "2"]]])).rejects.toThrow(/monthly total/);
  });

  it("keeps commitments, missing charges and upfront costs out of PAYG mappings", async () => {
    await expect(parse("8", "0", "3-year reservation")).rejects.toThrow(/pay-as-you-go/);
    await expect(parse("8", "0", "Savings Plan")).rejects.toThrow(/pay-as-you-go/);
    await expect(parse("8", "15")).rejects.toThrow(/pay-as-you-go/);
    await expect(parse("N/A")).rejects.toThrow(/missing or invalid/);
  });

  it("fails before unzipping oversized, truncated and non-xlsx files", async () => {
    await expect(readSheets(new File(["a"], "wrong.xlsx"))).rejects.toThrow(WorkbookError);
    await expect(readSheets(new File(["a"], "wrong.xlsm"))).rejects.toThrow(/xlsx/);
    await expect(readSheets({ name: "too-big.xlsx", size: 15 * 1024 * 1024 + 1 } as File)).rejects.toThrow(/15 MB/);
  });
});
