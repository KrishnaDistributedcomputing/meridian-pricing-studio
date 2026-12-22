import ExcelJS from "exceljs";
import { readXlsxSheets, WorkbookLimitError } from "./ooxml";
import { BULK_HEADERS, isBulkHeader, parseBulkTable, parseCalculatorWorkbook, parseDelimited, parseJsonUpload, type LineColumnMap, type ParseResult } from "./parser-core";
export * from "./parser-core";

const MAX_BYTES = 15 * 1024 * 1024;

export async function templateWorkbook(): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const estimates = workbook.addWorksheet("Estimates");
  estimates.addRow([...BULK_HEADERS]);
  estimates.getRow(1).font = { bold: true };
  const instructions = workbook.addWorksheet("Instructions");
  instructions.addRow(["Enter one saved estimate per row on the Estimates sheet."]);
  instructions.addRow(["EstimateName and MonthlyTotal are required. A monthly total of 0 is valid."]);
  instructions.addRow(["Leave AnnualTotal and UpfrontTotal blank when they are unknown. Zero is different from a blank cell."]);
  instructions.addRow(["Currency is a 3-letter code such as USD. A bare $ is flagged for review."]);
  instructions.addRow(["CostingURL applies only to that row. Paste the Azure Pricing Calculator Share link."]);
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

export async function parseUpload(fileName: string, bytes: Uint8Array, columnMap?: LineColumnMap | null): Promise<ParseResult> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return { ok: false, code: "unsupported", error: bytes.byteLength === 0 ? "The file is empty." : "That file is larger than 15 MB." };
  }
  const kind = sniff(bytes);
  if (kind === "encrypted") {
    return { ok: false, code: "encrypted", error: "This workbook is password-protected. Remove the password and upload it again." };
  }
  if (kind === "xls") {
    return { ok: false, code: "unsupported", error: "Older .xls workbooks are not read. Save the file as .xlsx, or upload a CSV or JSON export." };
  }
  if (kind === "text") {
    // Decode the bounded file once. A byte sample can end inside a UTF-8 code point.
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return { ok: false, code: "unsupported", error: "Use a valid UTF-8 CSV or JSON file." };
    }
    if (/[^\t\r\n\x20-\x7e\u00a0-\uffff]/.test(text)) {
      return { ok: false, code: "unsupported", error: "Upload an .xlsx workbook, a UTF-8 CSV file, or a JSON export." };
    }
    if (fileName.toLowerCase().endsWith(".json") || /^[\s]*[\[{]/.test(text)) {
      const parsed = parseJsonUpload(text, fileName);
      if (parsed.ok && parsed.kind === "single") parsed.estimate.assumptions.inputFormat = "json";
      return parsed;
    }
    return parseBulkTable(parseDelimited(text, ","), "csv");
  }
  try {
    const sheets = readXlsxSheets(bytes).filter((sheet) => sheet.name.toLowerCase() !== "instructions");
    if (sheets.length === 0) {
      return { ok: false, code: "corrupt", error: "This file is damaged or not a valid workbook. Export it again from Azure Pricing Calculator." };
    }
    if (!columnMap) {
      const bulk = sheets.find((sheet) => sheet.rows.slice(0, 30).some((row) => isBulkHeader(row)));
      if (bulk) return parseBulkTable(bulk.rows, "xlsx");
    }
    const parsed = parseCalculatorWorkbook(fileName, sheets, columnMap ?? null);
    if (parsed.ok && parsed.kind === "single") parsed.estimate.assumptions.inputFormat = "xlsx";
    return parsed;
  } catch (error) {
    if (error instanceof WorkbookLimitError) {
      return { ok: false, code: "unsupported", error: "This workbook is too large to read once unpacked. Remove extra sheets or export it again from Azure Pricing Calculator." };
    }
    const message = error instanceof Error ? error.message : "";
    if (/password|encrypt/i.test(message)) {
      return { ok: false, code: "encrypted", error: "This workbook is password-protected. Remove the password and upload it again." };
    }
    return { ok: false, code: "corrupt", error: "This file is damaged or not a valid workbook. Export it again from Azure Pricing Calculator." };
  }
}

function sniff(bytes: Uint8Array): "xlsx" | "text" | "xls" | "encrypted" {
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return "xls";
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const probe = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 8000))).toString("latin1");
    if (probe.includes("EncryptionInfo") || probe.includes("EncryptedPackage")) return "encrypted";
    return "xlsx";
  }
  return "text";
}
