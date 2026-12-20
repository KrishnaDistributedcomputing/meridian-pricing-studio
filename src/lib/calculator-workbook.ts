import ExcelJS from "exceljs";
import type { CalculatorPlan } from "./calculator-builder";

const CALCULATOR = "https://azure.microsoft.com/en-us/pricing/calculator/";
const HEADER = 4;
const MONEY = '#,##0.00';
const NAVY = "FF173556";
const TEAL = "FF006B68";

function paint(cell: ExcelJS.Cell, background: string, color: string, bold = false) {
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: background } };
  cell.font = { name: "Calibri", size: 11, bold, color: { argb: color } };
  cell.alignment = { vertical: "middle", wrapText: true, indent: 1 };
}

function sheet(book: ExcelJS.Workbook, plan: CalculatorPlan, name: string, widths: number[], headings: string[], guide: string) {
  const tab = book.addWorksheet(name, {
    views: [{ state: "frozen", ySplit: HEADER, showGridLines: false }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:4" },
  });
  widths.forEach((width, i) => { tab.getColumn(i + 1).width = width; });
  const banner = (row: number, text: ExcelJS.CellValue, background: string, color: string, height: number) => {
    tab.mergeCells(row, 1, row, widths.length);
    const cell = tab.getCell(row, 1);
    cell.value = text;
    paint(cell, background, color, row !== 3);
    tab.getRow(row).height = height;
    return cell;
  };
  const title = banner(1, `${plan.name}    /    ${name} (${plan.currency})`, NAVY, "FFFFFFFF", 46);
  title.font = { ...title.font, size: 15 };
  const link = banner(2, { text: "Open Azure Pricing Calculator", hyperlink: CALCULATOR }, "FFEAF3FE", "FF005A9E", 24);
  link.font = { ...link.font, underline: true };
  banner(3, guide, "FFF3F7FB", NAVY, 36);
  const header = tab.addRow(headings);
  header.height = 32;
  header.eachCell((cell) => paint(cell, TEAL, "FFFFFFFF", true));
  return tab;
}

// Plain strings stay literal in XLSX, even if the user starts a label or note with "=".
function addLine(tab: ExcelJS.Worksheet, id: number, values: (string | number)[]) {
  const row = tab.addRow([id, ...values]);
  let height = 26;
  row.eachCell((cell, column) => {
    paint(cell, id % 2 ? "FFFFFFFF" : "FFF2F6FA", NAVY, column === 1);
    const width = Math.max(1, (tab.getColumn(column).width ?? 18) - 5);
    const lines = cell.text.split("\n").reduce((n, part) => n + Math.max(1, Math.ceil(part.length / width)), 0);
    height = Math.max(height, 15 * lines + 7);
  });
  row.height = Math.min(409, height);
  return row;
}

/** Create a local working copy for manual calculator entry. Only Excel's total cells contain formulas. */
export async function buildCalculatorWorkbook(plan: CalculatorPlan): Promise<Uint8Array> {
  if (!plan.lines.length) throw new Error("Add a service before exporting.");
  const book = new ExcelJS.Workbook();
  book.creator = "Meridian Pricing Studio";
  book.calcProperties.fullCalcOnLoad = true;
  const cost = sheet(book, plan, "Costing", [9, 26, 23, 29, 21, 10, 19, 19], [
    "Line", "Service", "Role", "SKU or meter", "Region", "Qty", `Monthly (${plan.currency})`, `Upfront (${plan.currency})`,
  ], "Use Configuration to recreate each line in Azure Pricing Calculator. Enter the full line costs in blue, including 0 when confirmed. Totals appear once both columns are complete.");
  const config = sheet(book, plan, "Configuration", [9, 25, 22, 26, 30, 42], [
    "Line", "Service", "Role", "SKU or meter", "Setting", "Value",
  ], "Match the line number to Costing. Set the region, quantity and product options in the calculator, then check the currency and pricing agreement before recording costs.");

  plan.lines.forEach((line, index) => {
    const id = index + 1;
    const identity = [line.service, line.role, line.sku];
    const row = addLine(cost, id, [...identity, line.region, line.quantity]);
    for (const column of [7, 8]) {
      const cell = row.getCell(column);
      paint(cell, "FFDEEDFF", "FF00498A");
      cell.numFmt = MONEY;
      cell.dataValidation = {
        type: "decimal", operator: "greaterThanOrEqual", formulae: [0], allowBlank: true,
        showErrorMessage: true, errorStyle: "stop", error: "Enter a nonnegative cost or leave the cell blank.",
      };
    }
    addLine(config, id, [...identity, "Region", line.region]);
    addLine(config, id, [...identity, "Quantity", line.quantity]);
    for (const setting of line.settings) addLine(config, id, [...identity, setting.label, setting.value]);
    if (line.notes) addLine(config, id, [...identity, "Notes", line.notes]);
  });

  const first = HEADER + 1;
  const last = HEADER + plan.lines.length;
  cost.autoFilter = `A${HEADER}:H${last}`;
  config.autoFilter = `A${HEADER}:F${config.rowCount}`;
  const total = cost.getRow(last + 1);
  total.height = 30;
  cost.mergeCells(total.number, 1, total.number, 6);
  total.getCell(1).value = `All services (${plan.currency})`;
  paint(total.getCell(1), NAVY, "FFFFFFFF", true);
  for (const col of ["G", "H"]) {
    const cell = total.getCell(col);
    cell.value = { formula: `IF(COUNT(G${first}:H${last})=${plan.lines.length * 2},SUM(${col}${first}:${col}${last}),"")` };
    paint(cell, NAVY, "FFFFFFFF", true);
    cell.numFmt = MONEY;
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}
