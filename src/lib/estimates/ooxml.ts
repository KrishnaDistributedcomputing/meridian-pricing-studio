import { inflateRawSync } from "node:zlib";

export type WorkbookSheet = {
  name: string;
  rows: string[][];
  formats: string[];
};

/** Hard limits for reading an uploaded workbook. A real Azure export is far below all of them. */
export const XLSX_LIMITS = {
  maxEntries: 2000,
  maxEntryBytes: 16 * 1024 * 1024,
  maxTotalBytes: 48 * 1024 * 1024,
} as const;

export class WorkbookLimitError extends Error {
  constructor(message = "The workbook is too large to read once unpacked.") {
    super(message);
    this.name = "WorkbookLimitError";
  }
}

type ZipEntry = {
  method: number;
  flags: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
};

type ZipReader = (name: string) => Buffer | null;

export function readXlsxSheets(bytes: Uint8Array): WorkbookSheet[] {
  const byName = openZip(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const workbook = text(byName, "xl/workbook.xml");
  const rels = text(byName, "xl/_rels/workbook.xml.rels");
  if (!workbook || !rels) throw new Error("workbook");
  const targets = new Map<string, string>();
  for (const tag of tags(rels, "Relationship")) {
    const id = attr(tag, "Id");
    const target = attr(tag, "Target");
    if (id && target) targets.set(id, target.replace(/^\//, "").replace(/^xl\//, ""));
  }
  const shared = sharedStrings(text(byName, "xl/sharedStrings.xml") ?? "");
  const styles = styleFormats(text(byName, "xl/styles.xml") ?? "");
  const sheets: WorkbookSheet[] = [];
  for (const tag of tags(workbook, "sheet")) {
    const name = attr(tag, "name") || "Sheet";
    const id = attr(tag, "r:id") || attr(tag, "id");
    const target = id ? targets.get(id) : undefined;
    if (!target) continue;
    const xml = text(byName, `xl/${target}`);
    if (!xml) continue;
    const parsed = readSheet(xml, shared, styles);
    sheets.push({ name, rows: parsed.rows, formats: parsed.formats });
  }
  return sheets;
}

function openZip(buffer: Buffer, limits: typeof XLSX_LIMITS = XLSX_LIMITS): ZipReader {
  const need = (offset: number, length: number) => {
    if (!Number.isInteger(offset) || offset < 0 || length < 0 || offset + length > buffer.length) throw new Error("zip");
  };
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("zip");
  need(eocd, 22);
  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || cursor === 0xffffffff) throw new Error("zip64");
  if (count > limits.maxEntries) throw new WorkbookLimitError("The workbook holds too many parts to read.");
  const entries = new Map<string, ZipEntry>();
  for (let index = 0; index < count; index += 1) {
    need(cursor, 46);
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("zip");
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    need(cursor + 46, nameLength);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8").replace(/\\/g, "/");
    if (!entries.has(name)) entries.set(name, { method, flags, compressedSize, uncompressedSize, localOffset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  const cache = new Map<string, Buffer | null>();
  let total = 0;
  return (name: string) => {
    if (cache.has(name)) return cache.get(name) ?? null;
    const entry = entries.get(name);
    if (!entry) return null;
    if (entry.flags & 0x1) throw new Error("encrypted workbook part");
    if (entry.uncompressedSize > limits.maxEntryBytes || entry.compressedSize > limits.maxEntryBytes) throw new WorkbookLimitError();
    need(entry.localOffset, 30);
    if (buffer.readUInt32LE(entry.localOffset) !== 0x04034b50) throw new Error("zip");
    const start = entry.localOffset + 30 + buffer.readUInt16LE(entry.localOffset + 26) + buffer.readUInt16LE(entry.localOffset + 28);
    need(start, entry.compressedSize);
    const compressed = buffer.subarray(start, start + entry.compressedSize);
    const budget = Math.min(limits.maxEntryBytes, limits.maxTotalBytes - total);
    if (budget <= 0) throw new WorkbookLimitError();
    let data: Buffer | null;
    if (entry.method === 0) {
      if (compressed.length > budget) throw new WorkbookLimitError();
      data = Buffer.from(compressed);
    } else if (entry.method === 8) {
      try {
        data = inflateRawSync(compressed, { maxOutputLength: budget });
      } catch (error) {
        if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" || error instanceof RangeError) throw new WorkbookLimitError();
        throw error;
      }
    } else {
      data = null;
    }
    total += data?.length ?? 0;
    cache.set(name, data);
    return data;
  };
}

function text(files: ZipReader, name: string): string | null {
  const data = files(name);
  return data ? data.toString("utf8") : null;
}

function tags(xml: string, name: string): string[] {
  const found: string[] = [];
  // The body may not contain another opening tag of the same name. That keeps a run of unclosed tags linear
  // instead of quadratic, and stops a self-closing <c .../> from swallowing the next cell.
  const open = `<(?:[\\w]+:)?${name}\\b`;
  const pattern = new RegExp(`${open}([^>]*)(?:/>|>((?:(?!${open})[\\s\\S])*?)</(?:[\\w]+:)?${name}>)`, "g");
  for (const match of xml.matchAll(pattern)) found.push(match[0]);
  return found;
}

function attr(tag: string, name: string): string {
  const match = new RegExp(`(?:^|\\s)${name.replace(":", "\\:")}="([^"]*)"`).exec(tag);
  return match ? decodeXml(match[1]) : "";
}

function inner(tag: string): string {
  const open = tag.indexOf(">");
  const close = tag.lastIndexOf("</");
  if (open < 0 || close < 0 || tag.endsWith("/>")) return "";
  return tag.slice(open + 1, close);
}

function sharedStrings(xml: string): string[] {
  if (!xml) return [];
  return tags(xml, "si").map((tag) => {
    const body = inner(tag).replace(/<(?:[\w]+:)?rPh\b[\s\S]*?<\/(?:[\w]+:)?rPh>/g, "");
    return tags(body, "t").map((item) => decodeXml(inner(item))).join("").trim();
  });
}

function styleFormats(xml: string): string[] {
  const formats = new Map<number, string>([
    [5, '"$"#,##0'],
    [6, '"$"#,##0'],
    [7, '"$"#,##0.00'],
    [8, '"$"#,##0.00'],
    [44, '"$"#,##0.00'],
  ]);
  for (const tag of tags(xml, "numFmt")) {
    const id = Number(attr(tag, "numFmtId"));
    const code = attr(tag, "formatCode");
    if (Number.isFinite(id) && code) formats.set(id, code);
  }
  const xfs = tags(xml, "cellXfs").flatMap((block) => tags(inner(block) || block, "xf"));
  return xfs.map((tag) => formats.get(Number(attr(tag, "numFmtId"))) ?? "");
}

function readSheet(xml: string, shared: string[], styles: string[]): { rows: string[][]; formats: string[] } {
  const used = new Set<string>();
  const cells = new Map<number, Map<number, string>>();
  let maxRow = 0;
  let maxCol = 0;
  for (const tag of tags(xml, "c")) {
    const ref = attr(tag, "r");
    if (!ref) continue;
    const row = rowIndex(ref);
    const column = columnIndex(ref);
    if (row > 5000 || column > 40) continue;
    const style = styles[Number(attr(tag, "s")) || 0] ?? "";
    const value = cellText(tag, attr(tag, "t"), shared, style);
    if (style && value) used.add(style);
    if (!cells.has(row)) cells.set(row, new Map());
    cells.get(row)?.set(column, value);
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, column);
  }
  const rows: string[][] = [];
  for (let row = 0; row <= maxRow; row += 1) {
    const line = cells.get(row);
    const values = Array.from({ length: maxCol + 1 }, (_, column) => line?.get(column) ?? "");
    rows.push(values);
  }
  return { rows, formats: [...used] };
}

function cellText(tag: string, type: string, shared: string[], format: string): string {
  if (type === "inlineStr") return tags(inner(tag), "t").map((item) => decodeXml(inner(item))).join("").trim();
  const raw = decodeXml(inner(tags(inner(tag), "v")[0] ?? "")).trim();
  if (!raw) return "";
  if (type === "s") return shared[Number(raw)] ?? "";
  if (type === "str" || type === "b") return raw;
  if (!/^[-+]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(raw)) return raw;
  const symbol = currencyPrefix(format);
  return symbol ? `${symbol}${raw}` : raw;
}

function currencyPrefix(format: string): string {
  // [$-409] is a locale tag. [$CAD-1009] identifies Canadian dollars.
  const code = format.toUpperCase().replace(/\[\$-[^\]]+\]/g, "");
  const currency = code.match(/\b(USD|CAD|EUR|GBP|AUD|JPY|INR|CHF|BRL|SGD|SEK|NOK|NZD)\b/);
  if (currency) return currency[1] + " ";
  if (code.includes("CA$") || code.includes("C$")) return "CA$";
  if (code.includes("A$")) return "A$";
  if (code.includes("US$")) return "US$";
  if (code.includes("€")) return "€";
  if (code.includes("£")) return "£";
  if (code.includes("₹")) return "₹";
  if (code.includes("$")) return "$";
  return "";
}

function columnIndex(ref: string): number {
  const letters = ref.match(/[A-Z]+/i)?.[0].toUpperCase() ?? "A";
  let value = 0;
  for (const char of letters) value = value * 26 + (char.charCodeAt(0) - 64);
  return value - 1;
}

function rowIndex(ref: string): number {
  return Math.max(0, Number(ref.match(/\d+/)?.[0] ?? "1") - 1);
}

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
