// Read static values only. Never open embedded resources, execute formulas, or follow external relationships.
const MIB = 1024 * 1024;
const FILE = 15 * MIB, PART = 16 * MIB, ALL = 48 * MIB, COUNT = 2000;
const MAX_ROWS = 5000, MAX_COLS = 40;
const decode = new TextDecoder("utf-8", { fatal: true });
export class WorkbookError extends Error { }
function reject(message = "Cannot read this workbook. Export a fresh, unprotected .xlsx file from Azure Pricing Calculator."): never {
  throw new WorkbookError(message);
}
const limits = "This workbook exceeds the safe reading limits. Export only the estimate you want to model.";
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i;
  for (let j = 0; j < 8; j++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});
function verify(data: Uint8Array, expected: number) {
  let v = 0xffffffff;
  for (const byte of data) v = (v >>> 8) ^ crcTable[(v ^ byte) & 255];
  if (((v ^ 0xffffffff) >>> 0) !== expected) reject();
}

type Entry = { method: number; size: number; data: Uint8Array<ArrayBuffer>; crc: number };
async function archive(file: File) {
  if (!/\.xlsx$/i.test(file.name)) reject("Choose a PAYG .xlsx export from Azure Pricing Calculator.");
  if (!file.size || file.size > FILE) reject("Choose a nonempty .xlsx file up to 15 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const short = (n: number) => view.getUint16(n, true);
  const long = (n: number) => view.getUint32(n, true);
  if (bytes.length < 22 || long(0) !== 0x04034b50) reject();
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && long(end) !== 0x06054b50) end--;
  if (end < 0 || long(end) !== 0x06054b50 || end + 22 + short(end + 20) !== bytes.length || long(end + 4) !== 0) reject();
  const count = short(end + 10);
  const central = long(end + 16);
  if (short(end + 8) !== count || count > COUNT || central + long(end + 12) !== end) reject(limits);
  let at = central, total = 0;
  const parts = new Map<string, Entry>();
  for (let n = 0; n < count; n++) {
    if (at + 46 > end || long(at) !== 0x02014b50) reject();
    const method = short(at + 10), compressed = long(at + 20), size = long(at + 24);
    const nameLen = short(at + 28), offset = long(at + 42);
    if (offset + 30 > central || at + 46 + nameLen > end) reject();
    const name = decode.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    total += size;
    if (size > PART || compressed > PART || total > ALL) reject(limits);
    if ((short(at + 8) & 1) || (short(offset + 6) & 1) || ![0, 8].includes(method) || long(offset) !== 0x04034b50 || short(offset + 8) !== method) reject();
    if (!name || nameLen > 1024 || /\\|^\/|(^|\/)\.\.(\/|$)|\0/.test(name) || parts.has(name)) reject();
    if (/vbaProject|macrosheets\//i.test(name)) reject("Use a macro-free Azure Pricing Calculator export.");
    if (short(offset + 26) !== nameLen || decode.decode(bytes.subarray(offset + 30, offset + 30 + nameLen)) !== name) reject();
    const start = offset + 30 + nameLen + short(offset + 28);
    if (start + compressed > central) reject();
    parts.set(name, { method, size, crc: long(at + 16), data: bytes.subarray(start, start + compressed) });
    at += 46 + nameLen + short(at + 30) + short(at + 32);
  }
  if (at !== end || !parts.has("[Content_Types].xml")) reject();
  const seen = new Set<string>();
  let used = 0;
  return async (name: string) => {
    const entry = parts.get(name);
    if (!entry) return null;
    if (seen.has(name)) reject();
    seen.add(name);
    const { method, size, crc, data } = entry;
    let body = data;
    if (method === 8) {
      if (typeof DecompressionStream === "undefined") reject("Use a current browser that supports local ZIP decompression.");
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      body = new Uint8Array(size);
      let p = 0;
      try {
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          if (p + next.value.length > size) reject(limits);
          body.set(next.value, p);
          p += next.value.length;
        }
      } finally {
        await reader.cancel().catch(() => { });
      }
      if (p !== size) reject();
    }
    if (body.length !== size) reject();
    verify(body, crc);
    const xml = decode.decode(body);
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) reject();
    for (let i = xml.indexOf("<"); i !== -1; i = xml.indexOf("<", i + 1)) if (++used > 500000) reject(limits);
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.doctype || doc.querySelector("parsererror")) reject();
    return doc;
  };
}
const tags = (doc: Document | Element, name: string) => Array.from(doc.getElementsByTagNameNS("*", name));
const text = (element: Element) => tags(element, "t").map(t => t.textContent ?? "").join("").trim();
export type Grid = string[][];
export async function readSheets(file: File) {
  const read = await archive(file);
  const book = await read("xl/workbook.xml");
  const rels = await read("xl/_rels/workbook.xml.rels");
  if (!book || !rels || book.documentElement.localName !== "workbook") reject();
  const relationships = new Map<string, string>();
  for (const rel of tags(rels, "Relationship")) {
    if (rel.getAttribute("TargetMode") === "External" || !rel.getAttribute("Type")?.endsWith("/worksheet")) continue;
    const path = (rel.getAttribute("Target") || "").replace(/^\/?xl\//, "");
    if (/^worksheets\/[\w.-]+\.xml$/.test(path)) relationships.set(rel.getAttribute("Id") || "", "xl/" + path);
  }
  const strings = await read("xl/sharedStrings.xml");
  const shared = strings ? tags(strings, "si").map(text) : [];
  const result: Grid[] = [];
  let chars = 0;
  for (const sheet of tags(book, "sheet")) {
    if (!["visible", ""].includes(sheet.getAttribute("state") || "")) continue;
    const id = sheet.getAttribute("r:id") || Array.from(sheet.attributes).find(a => a.localName === "id")?.value || "";
    const path = relationships.get(id);
    if (!path) continue;
    const xml = await read(path);
    if (!xml || xml.documentElement.localName !== "worksheet") reject();
    const grid: Grid = [];
    for (const row of tags(xml, "row")) {
      const data: string[] = [];
      for (const cell of tags(row, "c")) {
        const ref = cell.getAttribute("r")?.match(/^([A-Z]{1,3})\d+$/);
        if (!ref) reject();
        const col = [...ref[1]].reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0) - 1;
        const type = cell.getAttribute("t");
        const raw = tags(cell, "v")[0]?.textContent?.trim() ?? "";
        if (tags(cell, "f").length && !raw) reject("An Excel formula has no saved result. Recalculate and save the workbook before opening it here.");
        if (type === "e") reject("The workbook contains a cell error. Check the original estimate.");
        let value = type === "inlineStr" ? text(cell) : raw;
        if (type === "s") {
          if (!/^\d+$/.test(raw) || shared[Number(raw)] == null) reject();
          value = shared[Number(raw)];
        }
        if (!value) continue;
        chars += value.length;
        if (value.length > 32768 || chars > 4 * MIB || col >= MAX_COLS || grid.length >= MAX_ROWS) reject(limits);
        if (data[col] != null) reject();
        while (data.length < col) data.push("");
        if (data[col]) reject();
        data[col] = value;
      }
      if (data.length) grid.push(data);
    }
    if (grid.length) result.push(grid);
  }
  if (!result.length) reject();
  return result;
}
