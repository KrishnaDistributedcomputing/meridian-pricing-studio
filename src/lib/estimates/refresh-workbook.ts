import ExcelJS from "exceljs";
import { addTokenRates, isAiQuote } from "../ai/saved-quote";
import type { ParsedEstimate } from "./parser";
import type { RefreshReview } from "./refresh";

/** The refreshed download is clearly separate from the original Microsoft export. */
export async function refreshWorkbook(estimate: ParsedEstimate, review: RefreshReview) {
  const book = new ExcelJS.Workbook();
  book.creator = "Meridian Pricing Studio";
  const sheet = book.addWorksheet("Estimate");
  const compare = book.addWorksheet("Price review");
  const number = (value: string | null) => value == null ? null : Number(value);
  const format = '#,##0.00########;[Red](#,##0.00########);0.00';
  const header = (tab: ExcelJS.Worksheet, labels: string[]) => {
    const row = tab.addRow(labels);
    row.height = 23;
    row.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF124567" } };
      cell.alignment = { vertical: "middle" };
    });
    tab.views = [{ state: "frozen", ySplit: row.number, xSplit: 1 }];
    return row.number;
  };
  sheet.addRows([
    ["Estimate name", estimate.name], ["Currency", review.currency],
    ["Monthly total", number(review.monthly.after)], ["Annual total", number(review.annual.after)],
    ["Upfront total", number(review.upfront.after)], ["CreatedUTC", review.checkedAt],
    ["Price level", estimate.priceLevel], ["Scenario", estimate.scenario], ["Support plan", estimate.supportPlan],
    ["Pricing source", "Meridian · Azure retail review"],
  ]);
  for (const i of [3, 4, 5]) sheet.getCell(i, 2).numFmt = format;
  const retainedColumns = [...new Set(estimate.lines.flatMap((line) => Object.keys(line.originalSettings)))].filter(
    key => /^(meterid|productname|product|metername|meter|billingunit|unitofmeasure|usageperresource|unitsperresourcemonth|os|operatingsystem|hourspermonth|payment|billingfrequency|redundancy|replication|purchaseoption|pricingmodel)$/.test(key.toLowerCase().replace(/[^a-z]/g, "")),
  );
  const start = header(sheet, ["Service", "Description", "Region", "SKU", "Quantity", "Usage", "Licensing", "Term", "Monthly cost", "Upfront cost", "Pricing", "Basis or reason", ...retainedColumns]);
  for (const [i, line] of estimate.lines.entries()) {
    const result = review.rows[i];
    const row = sheet.addRow([line.service, line.label, line.region, line.sku, number(line.quantity), line.usage,
      line.licensing, line.term, number(line.monthlyCost), number(line.upfrontCost), result.matched ? "Verified" : "Retained", result.reason, ...retainedColumns.map((key) => line.originalSettings[key] ?? "")]);
    row.getCell(9).numFmt = row.getCell(10).numFmt = format;
  }
  sheet.autoFilter = { from: { row: start, column: 1 }, to: { row: sheet.rowCount, column: 12 + retainedColumns.length } };
  [30, 54, 21, 25, 14, 23, 22, 22, 21, 20, 14, 62].forEach((width, i) => { sheet.getColumn(i + 1).width = width; });
  retainedColumns.forEach((_, i) => { sheet.getColumn(i + 13).width = 28; });
  for (const index of [2, 6, 12]) sheet.getColumn(index).alignment = { wrapText: true, vertical: "middle" };
  header(compare, [`Cost in ${review.currency}`, `Before · v${review.version}`, `After · v${review.version + 1}`, "Change", "Change %"]);
  for (const period of ["monthly", "annual", "upfront"] as const) {
    const movement = review[period];
    const base = Number(movement.before);
    const row = compare.addRow([period[0].toUpperCase() + period.slice(1), base, number(movement.after),
      number(movement.delta), base ? Number(movement.delta) / Math.abs(base) : null]);
    for (const index of [2, 3, 4]) row.getCell(index).numFmt = format;
    row.getCell(5).numFmt = "0.00%";
  }
  compare.addRow([]);
  compare.addRow(["Verified lines", review.matched]);
  compare.addRow(["Retained lines", review.rows.length - review.matched]);
  compare.addRow(["Changed lines", review.changed]);
  compare.addRow(["Review date (UTC)", review.checkedAt]);
  compare.addRow(["Basis", "Only verified differences are applied. The annual change equals 12 monthly changes. Other charges stay fixed."]);
  compare.mergeCells("B10:E10");
  compare.getCell("B10").alignment = { wrapText: true };
  compare.getRow(10).height = 36;
  compare.columns.forEach((c) => { c.width = 27; });
  if (Object.keys(estimate.assumptions).length) {
    const settings = book.addWorksheet("Assumptions");
    header(settings, ["Setting", "Value"]);
    settings.getColumn(1).width = 34;
    settings.getColumn(2).width = 90;
    settings.getColumn(2).alignment = { wrapText: true };
    for (const entry of Object.entries(estimate.assumptions)) settings.addRow(entry);
  }
  if (isAiQuote(estimate.lines)) addTokenRates(book, estimate);
  return new Uint8Array(await book.xlsx.writeBuffer());
}
