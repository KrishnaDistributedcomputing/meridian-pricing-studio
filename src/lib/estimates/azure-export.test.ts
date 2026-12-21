import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseAmount } from "./money";
import { repairShiftedRegion, visibleServiceLines } from "./line-display";
import { parseUpload } from "./parser";

describe("Azure Pricing Calculator exports", () => {
  it("reads a real ExportedEstimate workbook with title rows, rich text, sparse cells, and footer totals", async () => {
    const parsed = await parseUpload("ExportedEstimate - 2026-05-26T190115.790.xlsx", exportedEstimate());
    expect(parsed.ok && parsed.kind).toBe("single");
    if (!parsed.ok || parsed.kind !== "single") return;
    expect(parsed.estimate.name).toBe("Contoso production");
    expect(parsed.estimate.currency).toBe("CAD");
    expect(parsed.estimate.currencyFlag).toBeNull();
    expect(parsed.estimate.monthlyTotal).toBe("215.72");
    expect(parsed.estimate.upfrontTotal).toBe("0.00");
    expect(parsed.estimate.supportPlan).toBe("Included");
    expect(parsed.estimate.agreement).toBe("Microsoft Customer Agreement");
    expect(parsed.estimate.lines).toHaveLength(3);
    expect(parsed.estimate.lines.map((line) => line.service)).toEqual(["Virtual Machines", "Storage", "Storage"]);
    expect(parsed.estimate.lines[0]).toMatchObject({ region: "Canada Central", label: "web — D4s v5", monthlyCost: "156.22", upfrontCost: "0.00" });
    expect(parsed.estimate.lines[1].monthlyCost).toBe("20.00");
    expect(parsed.estimate.lines[1].upfrontCost).toBeNull();
    expect(parsed.estimate.lines[2].monthlyCost).toBe("10.50");
    expect(parsed.estimate.lines[2].upfrontCost).toBe("-50.00");
    expect(parsed.estimate.lines.some((line) => /support|total|disclaimer/i.test(line.service))).toBe(false);
  });

  it("returns a column map instead of a dead end, then saves the mapped sheet", async () => {
    const bytes = customSheet();
    const unrecognized = await parseUpload("custom.xlsx", bytes);
    expect(unrecognized.ok).toBe(false);
    if (unrecognized.ok) return;
    expect(unrecognized.code).toBe("mapping");
    expect(unrecognized.mode).toBe("lines");
    expect(unrecognized.sheets).toEqual(["Notes", "Custom"]);
    expect(unrecognized.sheet).toBe("Custom");
    expect(unrecognized.headerRow).toBe(3);
    expect(unrecognized.columns).toEqual(["Widget", "Place", "Blurb", "Fee", "Deposit", "Nickname"]);
    expect(unrecognized.sample?.[0]?.[0]).toBe("Virtual Machines");
    expect(unrecognized.sample).toHaveLength(1);

    const parsed = await parseUpload("custom.xlsx", bytes, {
      sheet: "Custom",
      headerRow: unrecognized.headerRow,
      service: 0,
      region: 1,
      description: 2,
      monthly: 3,
      upfront: 4,
      name: 5,
    });
    expect(parsed.ok && parsed.kind).toBe("single");
    if (!parsed.ok || parsed.kind !== "single") return;
    expect(parsed.estimate.name).toBe("Mystery export");
    expect(parsed.estimate.currency).toBe("USD");
    expect(parsed.estimate.monthlyTotal).toBe("10.00");
    expect(parsed.estimate.lines[0]).toMatchObject({ service: "Virtual Machines", region: "East US", label: "app — D4s", monthlyCost: "10.00", upfrontCost: "0" });
  });

  it("keeps support out of the lines and moves shifted Azure DNS configuration", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Estimate");
    [
      ["Estimate name", "Edge"],
      ["Currency", "USD"],
      ["Monthly total", "327.37"],
      ["Service category", "Service type", "Custom name", "Region", "Description", "Estimated monthly cost", "Estimated upfront cost"],
      ["Networking", "Application Gateway", "", "East US", "WAF v2", "$325.87", "$0.00"],
      ["Networking", "Azure DNS", "", "Zone 1, DNS, Public; 10 hosted DNS zones, 10 DNS queries", "", "$1.50", "$0.00"],
      ["Support", "Support", "0", "", "", "$0.00", ""],
      ["Total", "", "", "", "", "$327.37", "$0.00"],
    ].forEach((row) => sheet.addRow(row));
    const parsed = await parseUpload("edge.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer()));
    expect(parsed.ok && parsed.kind).toBe("single");
    if (!parsed.ok || parsed.kind !== "single") return;
    expect(parsed.estimate.lines.map((line) => line.service)).toEqual(["Application Gateway", "Azure DNS"]);
    expect(parsed.estimate.lines[1]).toMatchObject({
      label: "Zone 1, DNS, Public; 10 hosted DNS zones, 10 DNS queries",
      region: "Global",
    });
    expect(parsed.estimate.supportPlan).toBe("Support");
  });

  it("counts a total in the service column only once in fresh and previously saved exports", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Estimate");
    sheet.addRow(["Service category", "Service type", "Estimated monthly cost", "Estimated upfront cost"]);
    sheet.addRow(["Compute", "Virtual Machines", 400, 0]);
    sheet.addRow(["Storage", "Managed Disks", 60, 10]);
    sheet.addRow(["", "Total", 460, 10]);
    const parsed = await parseUpload("test.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer()));
    if (!parsed.ok || parsed.kind !== "single") throw Error("Expected a single estimate");
    expect(parsed.estimate.lines).toHaveLength(2);
    expect(Number(parsed.estimate.monthlyTotal)).toBe(460);
    expect(Number(parsed.estimate.upfrontTotal)).toBe(10);
    const rows = [...parsed.estimate.lines, { ...parsed.estimate.lines[0], service: "Grand total" }];
    expect(visibleServiceLines(rows)).toHaveLength(2);
  });

  it("drops footer rows with no service and fills the headline figures", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Estimate");
    [
      ["Service category", "Service type", "Custom name", "Region", "Description", "Estimated monthly cost", "Estimated upfront cost"],
      ["Networking", "Application Gateway", "", "North Central US", "WAF v2", "$325.87", "$0.00"],
      ["Security", "Azure Firewall", "", "North Central US", "Premium", "$1,277.50", "$10.00"],
      ["", "", "", "", "Microsoft Customer Agreement (MCA)", "", ""],
      ["", "", "", "", "", "", ""],
      ["", "", "", "", " ", "", ""],
      ["", "", "", "", "1603.37", "", "$0.00"],
      ["", "This estimate was created at 8/12/2026 4:06:49 PM UTC.", "", "", "", "", ""],
    ].forEach((row) => sheet.addRow(row));
    const parsed = await parseUpload("ExportedEstimate.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer()));
    expect(parsed.ok && parsed.kind).toBe("single");
    if (!parsed.ok || parsed.kind !== "single") return;
    expect(parsed.estimate.lines.map((line) => line.service)).toEqual(["Application Gateway", "Azure Firewall"]);
    expect(parsed.estimate.monthlyTotal).toBe("1603.37");
    expect(parsed.estimate.annualTotal).toBe("19240.44");
    expect(parsed.estimate.upfrontTotal).toBe("10.00");
    expect(parsed.estimate.agreement).toContain("Microsoft Customer Agreement");
    expect(parsed.estimate.createdUtc).toBe("2026-08-12T16:06:49.000Z");
  });

  it.each([
    ["Developer", "29.00", "129.00", "1548.00"],
    ["Included", "0.00", "100.00", "1200.00"],
    ["Developer", "29.005", "129.005", "1548.060"],
  ])("counts %s support at %s once in workbook and JSON totals", async (plan, fee, monthly, annual) => {
    for (const explicit of [false, true]) {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet("Estimate");
      sheet.addRows([
        ["Currency", "USD"], ["Service", "Description", "Monthly cost", "Upfront cost"],
        ["Virtual Machines", "App", "100.00", "4.00"], ["Support", plan, fee, "0.25"],
      ]);
      if (explicit) sheet.addRow(["Total", "", monthly, "4.25"]);
      const json = {
        currency: "USD", ...(explicit ? { monthlyTotal: monthly, upfrontTotal: "4.25" } : {}),
        lines: [{ service: "Virtual Machines", monthly: "100.00", upfront: "4.00" },
          { service: "Support", label: plan, monthly: fee, upfront: "0.25" }],
      };
      for (const result of [await parseUpload("support.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer())),
        await parseUpload("support.json", Buffer.from(JSON.stringify(json)))]) {
        expect(result).toMatchObject({ ok: true, kind: "single", estimate: {
          supportPlan: plan, lines: [{ service: "Virtual Machines" }], monthlyTotal: monthly, annualTotal: annual, upfrontTotal: "4.25",
        } });
      }
    }
  });

  it("reads UTF-8 across the old sample boundary and rejects invalid bytes anywhere", async () => {
    const header = "EstimateName,Currency,MonthlyTotal\n";
    const prefix = "a".repeat(199 - header.length);
    const csv = header + prefix + "東京,CAD,10";
    expect(await parseUpload("a.csv", Buffer.from(csv))).toMatchObject({
      ok: true, kind: "bulk", rows: [{ estimate: { name: prefix + "東京" } }],
    });
    for (const suffix of [[0xff], [0x00], [0xc3, 0x28], [0xf0, 0x9f]]) {
      expect(await parseUpload("b.csv", Buffer.concat([Buffer.from(csv), Buffer.from(suffix)]))).toMatchObject({ok: false, code: "unsupported"});
    }
  });

  it("parses currency symbols and European amounts", () => {
    expect(parseAmount("$1,234.56")).toMatchObject({ ok: true, value: "1234.56", symbol: "$" });
    expect(parseAmount("CA$1,234.56")).toMatchObject({ ok: true, value: "1234.56", symbol: "CA$" });
    expect(parseAmount("USD 1,234.56")).toMatchObject({ ok: true, value: "1234.56", symbol: "USD" });
    expect(parseAmount("€1.234,56")).toMatchObject({ ok: true, value: "1234.56", symbol: "€" });
    expect(parseAmount("($50.00)")).toMatchObject({ ok: true, value: "-50.00", symbol: "$" });
    expect(parseAmount("-")).toEqual({ blank: true });
    expect(parseAmount("N/A")).toEqual({ blank: true });
    expect(parseAmount("0")).toMatchObject({ ok: true, value: "0" });
  });

  it("preserves decimal precision and rejects malformed grouping and double signs", () => {
    for (const [source, value] of [
      ["€1,5", "1.5"], ["0,125", "0.125"], ["0,000125", "0.000125"], ["10,1234", "10.1234"],
      ["1,234", "1234"], ["1.234.567,89", "1234567.89"], ["1 234,56", "1234.56"],
      ["1.25e-7", "0.000000125"], ["-CA$12.50", "-12.50"], ["₹500", "500"],
    ]) expect(parseAmount(source)).toMatchObject({ ok: true, value });
    for (const source of ["1.2.3", "1,2,34", "20,4.55", "12 34", "(-10)", "-$-10", "USD €100", "invalid 123"]) {
      expect(parseAmount(source)).toEqual({ ok: false });
    }
  });

  it("never substitutes upfront cost or quantity for a missing monthly total", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Estimate");
    sheet.addRows([["Service", "Quantity", "Monthly cost", "Upfront cost"],
      ["Virtual Machines", 2, "CAD 30.01", 800], ["Support", "", "10.00", 0], ["Total", 2, "", 800]]);
    expect(await parseUpload("test.xlsx", new Uint8Array(await book.xlsx.writeBuffer()))).toMatchObject({
      ok: true, estimate: { currency: "CAD", monthlyTotal: "40.01", annualTotal: "480.12", upfrontTotal: "800" },
    });
  });

  it("reads explicit currencies only from monetary cells, including scientific notation", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Estimate");
    sheet.addRows([["Service", "Quantity", "Monthly cost"], ["Tokens", 1000, 0.0000001]]);
    sheet.getCell("B2").numFmt = '"CA$"#,##0.00';
    sheet.getCell("C2").numFmt = '[$JPY-411]#,##0.0000000';
    expect(await parseUpload("test.xlsx", new Uint8Array(await book.xlsx.writeBuffer()))).toMatchObject({
      ok: true, estimate: { currency: "JPY", monthlyTotal: "0.0000001", annualTotal: "0.0000012" },
    });
  });

  it("refuses mixed currencies and malformed charges instead of returning a partial subtotal", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Estimate");
    sheet.addRows([["Service", "Currency", "Monthly cost"], ["VM", "USD", 20], ["Storage", "CAD", 2]]);
    expect(await parseUpload("mixed.xlsx", new Uint8Array(await book.xlsx.writeBuffer()))).toMatchObject({
      ok: false, code: "mapping", error: expect.stringContaining("currencies"),
    });
    for (const row of [{ monthly: "USD 12" }, { currency: "EUR", monthly: 55 }, { monthly: "1,2,3" }]) {
      const data = { currency: "CAD", lines: [{ service: "VM", monthly: "100" }, { service: "Storage", ...row }] };
      expect(await parseUpload("mixed.json", Buffer.from(JSON.stringify(data)))).toMatchObject({ ok: false, code: "mapping" });
    }
    const csv = "EstimateName,Currency,MonthlyTotal\nOne,CAD,USD 5\nTwo,USD,1,234.56\nThree,CAD,\"1,234.56\"";
    expect(await parseUpload("mixed.csv", Buffer.from(csv))).toMatchObject({ ok: true, rows: [
      { status: "rejected" }, { status: "rejected" }, { status: "valid", estimate: { monthlyTotal: "1234.56" } },
    ] });
  });

  it("keeps the specific region when an imported configuration contains a longer Azure region name", () => {
    expect(repairShiftedRegion({ service: "Storage", label: "Logs", region: "East US 2; 100 GB" }).region).toBe("East US 2");
  });
});

function exportedEstimate(): Uint8Array {
  const strings = [
    "Contoso production",
    "Exported",
    "2026-05-26T19:01:15.790Z",
    "Service category",
    "Custom name",
    "Region",
    "Description",
    "Estimated monthly cost",
    "Estimated upfront cost",
    "Compute",
    "Virtual Machines",
    "Canada Central",
    "D4s v5",
    "$156.22",
    "$0.00",
    "Storage",
    "CA$20.00",
    "-",
    "disks",
    "Support",
    "Included",
    "$29.00",
    "Licensing program",
    "Microsoft Customer Agreement",
    "Total",
    "$215.72",
    "Disclaimer: Prices are estimates from the Azure Pricing Calculator and can change. This sentence is long enough to be a footer note rather than a resource line.",
    "($50.00)",
  ];
  const rich = `<si><r><rPr><b/></rPr><t>Service</t></r><r><t xml:space="preserve"> type</t></r></si>`;
  const shared = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length + 1}" uniqueCount="${strings.length + 1}">
${strings.map((value) => `<si><t>${escapeXml(value)}</t></si>`).join("")}
${rich}
</sst>`;
  const serviceType = strings.length;
  const sheet = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c></row>
<row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2" t="s"><v>2</v></c></row>
<row r="5">
<c r="A5" t="s"><v>3</v></c>
<c r="B5" t="s"><v>${serviceType}</v></c>
<c r="C5" t="s"><v>4</v></c>
<c r="D5" t="s"><v>5</v></c>
<c r="E5" t="s"><v>6</v></c>
<c r="G5" t="s"><v>7</v></c>
<c r="H5" t="s"><v>8</v></c>
</row>
<row r="6">
<c r="A6" t="s"><v>9</v></c>
<c r="B6" t="s"><v>10</v></c>
<c r="C6" t="inlineStr"><is><t>web</t></is></c>
<c r="D6" t="s"><v>11</v></c>
<c r="E6" t="s"><v>12</v></c>
<c r="G6" t="s"><v>13</v></c>
<c r="H6" t="s"><v>14</v></c>
</row>
<row r="7">
<c r="A7" t="s"><v>15</v></c>
<c r="B7" t="s"><v>15</v></c>
<c r="C7" t="s"><v>18</v></c>
<c r="D7" t="s"><v>11</v></c>
<c r="E7" t="s"><v>18</v></c>
<c r="G7" t="s"><v>16</v></c>
<c r="H7" t="s"><v>17</v></c>
</row>
<row r="8">
<c r="A8" t="s"><v>15</v></c>
<c r="B8" t="s"><v>15</v></c>
<c r="D8" t="s"><v>11</v></c>
<c r="E8" t="s"><v>18</v></c>
<c r="G8" s="1"><f>G6+G7</f><v>10.50</v></c>
<c r="H8" t="s"><v>27</v></c>
</row>
</sheetData>
</worksheet>`;
  const support = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="9"><c r="A9" t="s"><v>19</v></c><c r="E9" t="s"><v>20</v></c><c r="G9" t="s"><v>21</v></c></row>
<row r="10"><c r="A10" t="s"><v>22</v></c><c r="B10" t="s"><v>23</v></c></row>
<row r="11"><c r="A11" t="s"><v>24</v></c><c r="G11" t="s"><v>25</v></c><c r="H11" t="s"><v>14</v></c></row>
<row r="12"><c r="A12" t="s"><v>26</v></c></row>
</sheetData></worksheet>`;
  // Support, total, and disclaimer live on the estimate sheet. The string above was split by mistake; rebuild one sheet.
  const estimate = sheet.replace("</sheetData>", `${support.match(/<sheetData>([\s\S]*)<\/sheetData>/)?.[1] ?? ""}</sheetData>`);
  const cover = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Ignore this cover</t></is></c></row></sheetData></worksheet>`;
  return workbookZip([
    ["xl/workbook.xml", workbookXml([["Cover", "rId1"], ["Your Estimate", "rId2"]])],
    ["xl/_rels/workbook.xml.rels", rels([["rId1", "worksheets/sheet1.xml"], ["rId2", "worksheets/sheet2.xml"]])],
    ["xl/sharedStrings.xml", shared],
    ["xl/styles.xml", stylesXml()],
    ["xl/worksheets/sheet1.xml", cover],
    ["xl/worksheets/sheet2.xml", estimate],
  ]);
}

function customSheet(): Uint8Array {
  const rows = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="inlineStr"><is><t>Mystery export</t></is></c></row>
<row r="3"><c r="A3" t="inlineStr"><is><t>Widget</t></is></c><c r="B3" t="inlineStr"><is><t>Place</t></is></c><c r="C3" t="inlineStr"><is><t>Blurb</t></is></c><c r="D3" t="inlineStr"><is><t>Fee</t></is></c><c r="E3" t="inlineStr"><is><t>Deposit</t></is></c><c r="F3" t="inlineStr"><is><t>Nickname</t></is></c></row>
<row r="4"><c r="A4" t="inlineStr"><is><t>Virtual Machines</t></is></c><c r="B4" t="inlineStr"><is><t>East US</t></is></c><c r="C4" t="inlineStr"><is><t>D4s</t></is></c><c r="D4" t="inlineStr"><is><t>$10.00</t></is></c><c r="E4" t="inlineStr"><is><t>0</t></is></c><c r="F4" t="inlineStr"><is><t>app</t></is></c></row>
</sheetData></worksheet>`;
  const notes = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Nothing to map</t></is></c></row></sheetData></worksheet>`;
  return workbookZip([
    ["xl/workbook.xml", workbookXml([["Notes", "rId1"], ["Custom", "rId2"]])],
    ["xl/_rels/workbook.xml.rels", rels([["rId1", "worksheets/sheet1.xml"], ["rId2", "worksheets/sheet2.xml"]])],
    ["xl/worksheets/sheet1.xml", notes],
    ["xl/worksheets/sheet2.xml", rows],
  ]);
}

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;CA$&quot;#,##0.00"/></numFmts>
<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs>
</styleSheet>`;
}

function workbookXml(sheets: [string, string][]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${sheets.map(([name, id], index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="${id}"/>`).join("")}</sheets>
</workbook>`;
}

function rels(items: [string, string][]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${items.map(([id, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${target}"/>`).join("")}
</Relationships>`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

function workbookZip(files: [string, string][]): Uint8Array {
  const parts = files.map(([name, xml]) => ({ name, data: Buffer.from(xml) }));
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of parts) {
    const name = Buffer.from(file.name);
    const compressed = deflateRawSync(file.data);
    const crc = crc32(file.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const chunk = Buffer.concat([local, name, compressed]);
    locals.push(chunk);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += chunk.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(parts.length, 8);
  eocd.writeUInt16LE(parts.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, centralBuf, eocd]));
}

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}
