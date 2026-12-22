import { readWorkbookXml } from "./ooxml-core";
import { parseBillingWorkbook, parseCalculatorWorkbook, type ParsedEstimate } from "./parser-core";

export const demoFileLimit = 2 * 1024 * 1024;
const sizeError = "Use a smaller export with just the application VMs and disks.";
const invalid = "Choose an unencrypted .xlsx export from Azure Pricing Calculator.";

// Only read the XML parts needed for the quote. Limit actual stream output as
// well as declared lengths. No formulas, links or embedded objects are opened.
async function readParts(buffer: ArrayBuffer) {
  if (buffer.byteLength > demoFileLimit) throw Error(sizeError);
  const data = new DataView(buffer);
  const u16 = (p: number) => data.getUint16(p, true);
  const u32 = (p: number) => data.getUint32(p, true);
  let end = buffer.byteLength - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  if (end < 0 || u16(end + 10) > 128 || u32(0) !== 0x04034b50) throw Error(invalid);
  const xml = new Map<string, string>();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let offset = u32(end + 16);
  let budget = 4 * 1024 * 1024;
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(offset) !== 0x02014b50 || (u16(offset + 8) & 1)) throw Error(invalid);
    const method = u16(offset + 10), length = u32(offset + 20), size = u32(offset + 24);
    const local = u32(offset + 42);
    const name = decoder.decode(new Uint8Array(buffer, offset + 46, u16(offset + 28)));
    offset += 46 + u16(offset + 28) + u16(offset + 30) + u16(offset + 32);
    if (!/^xl\/(?:workbook|styles|sharedStrings|worksheets\/sheet\d+)\.xml$|^xl\/_rels\/workbook\.xml\.rels$/.test(name)) continue;
    if (xml.has(name) || u32(local) !== 0x04034b50 || (method !== 0 && method !== 8)) throw Error(invalid);
    if (size > budget || xml.size >= 12) throw Error(sizeError);
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + length > end) throw Error(invalid);
    const bytes = new Uint8Array(buffer, start, length);
    let content = "";
    if (method === 0) {
      if (length !== size) throw Error(invalid);
      content = decoder.decode(bytes);
    } else {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader();
      const output = new Uint8Array(size);
      let pos = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (pos + value.byteLength > size) { await reader.cancel(); throw Error(sizeError); }
        output.set(value, pos);
        pos += value.byteLength;
      }
      if (pos !== size) throw Error(invalid);
      content = decoder.decode(output);
    }
    budget -= size;
    xml.set(name, content);
  }
  return xml;
}

async function demoSheets(buffer: ArrayBuffer) {
  const parts = await readParts(buffer);
  const visited = new Set<string>();
  const sheets = readWorkbookXml(name => {
    if (visited.has(name)) throw Error(invalid);
    visited.add(name);
    return parts.get(name) ?? null;
  })
    .filter(s => s.name.toLowerCase() !== "instructions");
  if (!sheets.length) throw Error(invalid);
  for (const sheet of sheets) {
    if (sheet.rows.length > 505 || sheet.rows.some(row => row.some(cell => cell.length > 4000))) throw Error(sizeError);
  }
  return sheets;
}

export async function readBillingWorkbook(buffer: ArrayBuffer) {
  return parseBillingWorkbook(await demoSheets(buffer));
}

export async function readDemoWorkbook(buffer: ArrayBuffer) {
  const sheets = await demoSheets(buffer);
  if (sheets.filter(sheet => sheet.rows.some(row => row.some(value => value.trim()))).length !== 1)
    throw Error("Export one itemized estimate per workbook.");
  const result = parseCalculatorWorkbook("Estimate.xlsx", sheets, null, true);
  if (!result.ok) throw Error(result.error);
  if (result.kind !== "single" || !result.estimate.lines.length) throw Error("Export one itemized estimate.");
  const estimate = result.estimate;
  const charges = [estimate.monthlyTotal, estimate.upfrontTotal, ...estimate.lines.flatMap(l => [l.monthlyCost, l.upfrontCost])];
  if (charges.some(n => n != null && !Number.isSafeInteger(Math.round(Number(n) * 100)))) throw Error("Check workbook charges before comparing.");
  return estimate;
}

export function checkDemoWorkbook(estimate: ParsedEstimate) {
  const { lines, currency, monthlyTotal, upfrontTotal } = estimate;
  if (currency !== "USD") return "Export in USD with an explicit currency code. A dollar sign alone is ambiguous.";
  if (!lines.length || lines.some(line => !/^canada\s*central$/i.test(line.region))) return "Use Canada Central for every service to compare prices.";
  if (!lines.some(l => /^(?:azure )?virtual machines?$/i.test(l.service)) ||
      lines.some(l => !/^(?:azure )?(?:virtual machines?|managed disks?|disks?|storage(?: accounts?)?)$/i.test(l.service)))
    return "Keep only the app VMs and disks in this export. AI, Fabric and virtual desktops have separate budgets.";
  const disk = /\b(?:disks?|P10|premium ssd)\b/i;
  if (!lines.some(l => disk.test(l.service + " " + l.label + " " + l.sku)) ||
      lines.some(l => /storage/i.test(l.service) && !disk.test(l.label + " " + l.sku)))
    return "Include the app disks separately or identify the bundled disks in the VM description.";
  const commitment = /reservation|reserved|savings plan|\bspot\b|low priority|\d[ -]year/i;
  if (commitment.test(estimate.priceLevel + " " + estimate.scenario) || lines.some(l => commitment.test(l.term + " " + l.label)))
    return "Use pay-as-you-go pricing for each VM and disk.";
  if (upfrontTotal == null || Number(upfrontTotal) !== 0 || lines.some(l => l.upfrontCost != null && Number(l.upfrontCost) !== 0))
    return "The export must confirm zero upfront charges.";
  const total = Number(monthlyTotal);
  if (!(total > 0) || lines.some(l => l.monthlyCost == null || Number(l.monthlyCost) < 0) ||
      Math.round(total * 100) !== Math.round(lines.reduce((sum, l) => sum + Number(l.monthlyCost), 0) * 100))
    return "Check that all monthly charges are present and sum to a positive total without support or other fees.";
  return "";
}
