import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readXlsxSheets, WorkbookLimitError, XLSX_LIMITS } from "./ooxml";
import { parseUpload } from "./parser";

type Part = [name: string, data: Buffer | string, store?: boolean];

function zip(parts: Part[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [entry, raw, store] of parts) {
    const name = Buffer.from(entry);
    const data = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    const body = store ? data : deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(store ? 0 : 8, 10);
    header.writeUInt32LE(body.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    chunks.push(local, name, body);
    central.push(header, name);
    offset += 30 + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, directory, end]);
}

const WORKBOOK: Part = ["xl/workbook.xml", '<workbook><sheets><sheet name="Estimate" r:id="rId1"/></sheets></workbook>'];
const RELS: Part = ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'];

function workbook(sheetXml: string | Buffer, extra: Part[] = []): Buffer {
  return zip([WORKBOOK, RELS, ["xl/worksheets/sheet1.xml", sheetXml], ...extra]);
}

describe("xlsx reader limits", () => {
  it("refuses a zip bomb before it fills memory", async () => {
    const bomb = workbook(Buffer.alloc(XLSX_LIMITS.maxEntryBytes + 1024, 0x20));
    expect(bomb.length).toBeLessThan(100 * 1024);
    expect(() => readXlsxSheets(bomb)).toThrow(WorkbookLimitError);
    const parsed = await parseUpload("bomb.xlsx", bomb);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/too large to read once unpacked/);
  });

  it("caps the total unpacked size across parts", () => {
    const part = Buffer.alloc(XLSX_LIMITS.maxEntryBytes - 1024, 0x20);
    const rels = '<Relationships>' + [1, 2, 3, 4].map((n) => `<Relationship Id="rId${n}" Target="worksheets/sheet${n}.xml"/>`).join("") + "</Relationships>";
    const book = '<workbook><sheets>' + [1, 2, 3, 4].map((n) => `<sheet name="S${n}" r:id="rId${n}"/>`).join("") + "</sheets></workbook>";
    const bytes = zip([
      ["xl/workbook.xml", book],
      ["xl/_rels/workbook.xml.rels", rels],
      ...[1, 2, 3, 4].map((n): Part => [`xl/worksheets/sheet${n}.xml`, part]),
    ]);
    expect(() => readXlsxSheets(bytes)).toThrow(WorkbookLimitError);
  });

  it("refuses a stored part that claims more than the limit", () => {
    const bytes = workbook(Buffer.alloc(XLSX_LIMITS.maxEntryBytes + 1, 0x20), []);
    const stored = zip([WORKBOOK, RELS, ["xl/worksheets/sheet1.xml", Buffer.alloc(XLSX_LIMITS.maxEntryBytes + 1, 0x20), true]]);
    expect(() => readXlsxSheets(bytes)).toThrow(WorkbookLimitError);
    expect(() => readXlsxSheets(stored)).toThrow(WorkbookLimitError);
  });

  it("rejects offsets that point outside the file instead of reading past it", () => {
    const bytes = workbook('<worksheet><sheetData/></worksheet>');
    const broken = Buffer.from(bytes);
    const end = broken.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    broken.writeUInt32LE(broken.length + 500, end + 16);
    expect(() => readXlsxSheets(broken)).toThrow();
    expect(() => readXlsxSheets(broken)).not.toThrow(WorkbookLimitError);
  });

  it("does not unpack parts the workbook never references", () => {
    const unused = Buffer.alloc(XLSX_LIMITS.maxEntryBytes + 1024, 0x20);
    const bytes = workbook('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ok</t></is></c></row></sheetData></worksheet>', [["xl/media/huge.bin", unused]]);
    expect(readXlsxSheets(bytes)[0].rows[0][0]).toBe("ok");
  });

  it("reads a long run of unclosed cells in linear time", () => {
    const sheet = '<worksheet><sheetData><row r="1">' + '<c r="A1"><v>1</v>'.repeat(200_000) + "</row></sheetData></worksheet>";
    const started = Date.now();
    readXlsxSheets(workbook(sheet));
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("keeps a self-closing styled cell from swallowing the next cell", () => {
    const sheet = '<worksheet><sheetData><row r="1"><c r="A1" s="0"/><c r="B1"><v>5</v></c></row></sheetData></worksheet>';
    expect(readXlsxSheets(workbook(sheet))[0].rows[0]).toEqual(["", "5"]);
  });
});
