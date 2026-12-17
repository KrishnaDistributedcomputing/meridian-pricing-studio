import { inflateRawSync } from "node:zlib";

export type WorkbookSheet = {
  name: string;
  rows: string[][];
  formats: string[];
};

type ZipEntry = { name: string; data: Buffer };

export function readXlsxSheets(bytes: Uint8Array): WorkbookSheet[] {
  const files = unzip(Buffer.from(bytes));
  const byName = new Map(files.map((file) => [file.name.replace(/\\/g, "/"), file.data]));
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

function unzip(buffer: Buffer): ZipEntry[] {
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("zip");
  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("zip");
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(start, start + compressedSize);
    const data = method === 0 ? Buffer.from(compressed) : method === 8 ? inflateRawSync(compressed) : Buffer.alloc(0);
    entries.push({ name, data });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function text(files: Map<string, Buffer>, name: string): string | null {
  const data = files.get(name);
  return data ? data.toString("utf8") : null;
}

function tags(xml: string, name: string): string[] {
  const found: string[] = [];
  const pattern = new RegExp(`<(?:[\\w]+:)?${name}\\b([^>]*)(?:/>|>([\\s\\S]*?)</(?:[\\w]+:)?${name}>)`, "g");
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
    [37, '"$"#,##0'],
    [38, '"$"#,##0'],
    [39, '"$"#,##0.00'],
    [40, '"$"#,##0.00'],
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
  if (!/^[-+]?\d+(\.\d+)?$/.test(raw)) return raw;
  const symbol = currencyPrefix(format);
  return symbol ? `${symbol}${raw}` : raw;
}

function currencyPrefix(format: string): string {
  const code = format.toUpperCase();
  if (code.includes("CA$") || code.includes("[$CAD]") || code.includes('"CAD"')) return "CA$";
  if (code.includes("A$") || code.includes("[$AUD]")) return "A$";
  if (code.includes("€") || code.includes("[$EUR]")) return "€";
  if (code.includes("£") || code.includes("[$GBP]")) return "£";
  if (code.includes("$") || code.includes("[$USD]")) return "$";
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
