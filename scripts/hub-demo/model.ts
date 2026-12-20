import { readSheets, WorkbookError, type Grid } from "./read-xlsx";
import { parseAmount, currencyFromSymbol } from "@/lib/estimates/money";
import { CURRENCIES } from "@/lib/pricing/types";
import { isTotalLabel, repairShiftedRegion } from "@/lib/estimates/line-display";
import type { HubCostLine } from "@/lib/calculator/hub";

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "");
const colNames = {
  service: ["servicetype", "service", "product", "resource", "servicename"],
  name: ["customname", "itemname", "displayname", "name"],
  category: ["servicecategory", "category"],
  region: ["region", "location", "azureregion"],
  sku: ["sku", "armsku", "armskuname"],
  desc: ["description", "configuration", "details", "notes", "meter", "label"],
  monthly: ["estimatedmonthlycost", "monthlycost", "monthly", "estmonthlycost", "estimatedmonthly"],
  upfront: ["estimatedupfrontcost", "upfrontcost", "upfront", "estupfrontcost", "estimatedupfront"],
  currency: ["currency", "currencycode"],
  term: ["billingoption", "pricingtier", "term", "pricingmodel", "commitment", "purchaseoption"]
};
type Key = keyof typeof colNames;
const labels = Object.keys(colNames) as Key[];
const fail = (message: string): never => { throw new WorkbookError(message) };
const notPayg = "This estimate includes upfront costs or commitment terms. Use a pay-as-you-go export.";
const terms = /\b(?:reserv(?:ation|ed)s?|savings?[\s-]*plan|[13][\s-]*(?:year|yr)s?|(?:RI|SP)[- ]?[13]Y?)\b/i;
function headers(grid: Grid) {
  return grid.slice(0, 30).flatMap((row, index) => {
    const cells = row.map(x => norm(x.replace(/\s*[(\[]\s*([a-z]{3}|[$£€¥₹])\s*[)\]]\s*$/i, "").replace(/\s+(?:CAD|USD|EUR|GBP|AUD|JPY|INR)$/i, "")));
    const positions = {} as Record<Key, number>;
    for (const key of labels) positions[key] = cells.findIndex(x => colNames[key].includes(x));
    if (positions.service < 0 || positions.monthly < 0) return [];
    if (cells.filter(x => colNames.monthly.includes(x)).length > 1) fail("Only one monthly cost column is supported.");
    return [{ grid, index, positions }];
  });
}
export type Estimate = { name: string; currency: string; lines: HubCostLine[]; total: number; dollar: boolean };
export async function estimate(file: File, grids?: Grid[]): Promise<Estimate> {
  const sheets = grids ?? await readSheets(file);
  const all = sheets.flatMap(headers);
  if (!all.length) fail("Use an Azure Pricing Calculator export with Service type and Estimated monthly cost columns.");
  if (all.length !== 1) fail("Open a workbook containing one estimate at a time.");
  const { grid, index, positions: p } = all[0];
  let currency = "", dollar = false;
  function note(token: string) {
    if (!token) return;
    if (token === "$") { dollar = true; return }
    const value = token === "₹" ? "INR" : token === "¥" ? "JPY" : currencyFromSymbol(token);
    if (!value || !CURRENCIES.some(c => c === value)) fail("Use an export priced in " + CURRENCIES.join(", ") + ".");
    if (currency && currency !== value) fail("The workbook mixes currencies. Export all services in one currency.");
    currency = value!;
  }
  for (const [n, row] of grid.slice(0, index + 1).entries()) {
    if (n < index && terms.test(row.join(" "))) fail(notPayg);
    for (let i = 0; i < row.length; i++) {
      const cell = row[i];
      const match = cell.match(/^(?:billing\s+)?currency(?:\s+code)?\s*[:=-]?\s*(.*)$/i);
      if (n < index && match) {
        const val = match[1] || row.slice(i + 1).find(Boolean);
        if (val) note(val.match(/\b(?:USD|CAD|EUR|GBP|AUD|JPY|INR)\b/i)?.[0] || val);
      }
      if (n <= index) {
        const hint = cell.match(/\b(?:USD|CAD|EUR|GBP|AUD|JPY|INR)\b/i);
        if (hint) note(hint[0]);
        const code = cell.match(/cost\s*[(\[]\s*([A-Z]{3}|[$£€¥₹])\s*[)\]]/i);
        if (code) note(code[1]);
      }
    }
  }
  function cost(x: string) {
    // Validate separators and prefixes before using the general-purpose amount parser.
    const amount = x.match(/^(?:(USD|CAD|EUR|GBP|AUD|JPY|INR)\s*)?(?:(CA\$|C\$|US\$|A\$|[$£€¥₹])\s*)?(\+?(?:\d{1,3}(?:[ ,]\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+,\d+|\d+(?:\.\d+|,\d{2})?))$/i);
    if (!amount) return fail("A service charge is missing or invalid. Check the monthly and upfront columns.");
    // Check both parts in values like CAD $12.00. A code must not mask a conflicting symbol.
    note(amount[1]);
    note(amount[2]);
    const a = parseAmount(amount[3]);
    if (!("ok" in a) || !a.ok) return fail("A service charge is missing or invalid. Check the monthly and upfront columns.");
    const v = Number(a.value);
    if (!Number.isFinite(v) || v < 0 || v > 1e12) fail("Charges must be valid, nonnegative numbers.");
    return v;
  }
  const lines: HubCostLine[] = [];
  const totals: number[] = [];
  for (const row of grid.slice(0, index)) {
    const values = row.filter(Boolean);
    if (/^(?:estimated )?(monthly total|total monthly cost)$/i.test(values[0])) totals.push(cost(values[1] || ""));
    if (/^(?:estimated )?(upfront total|total upfront cost)$/i.test(values[0]) && cost(values[1] || "") > 0) fail(notPayg);
  }
  for (const row of grid.slice(index + 1)) {
    const get = (key: Key) => row[p[key]] || "";
    const service = get("service"), category = get("category"), monthly = get("monthly"), upfront = get("upfront");
    const first = row.find(Boolean) || "";
    const isTotal = [service, category, first].some(x => isTotalLabel(x) || /^(?:total monthly cost|monthly total|estimated total)$/i.test(x));
    if (terms.test(get("term")) || terms.test(get("desc"))) fail(notPayg);
    if (!service && !category && !monthly && get("desc") && /^(?:(?:CA|C|US|A)?[$£€¥₹]\s*)?[0-9]/.test(get("desc"))) {
      if (upfront && !/^[-–—]$/.test(upfront) && cost(upfront) !== 0) fail(notPayg);
      totals.push(cost(get("desc")));
      continue;
    }
    if (!isTotal && !monthly && !upfront && (!service || /^(?:licen[cs]ing|support|agreement|estimate|disclaimer|billing|this estimate|currency|created|taxes)\b/i.test(first))) continue;
    if (get("currency")) note(get("currency"));
    if (upfront && !/^[-–—]$/.test(upfront) && cost(upfront) !== 0) fail(notPayg);
    if (isTotal || (!service && !category && monthly && !get("name") && !get("desc"))) {
      totals.push(cost(monthly));
      continue;
    }
    if (!service && !category && !monthly) continue;
    const amount = cost(monthly);
    if (!service && !category) fail("A charge has no service name. Check the export before assigning costs.");
    if (/^support\b/i.test(service || category) && !amount) continue;
    const item = repairShiftedRegion({ service: service || category, region: get("region"), label: get("desc") });
    const detail = [item.service, get("sku"), item.label, item.region].filter(Boolean).join(" · ");
    lines.push({ id: String(lines.length + 1), name: (get("name") === "0" ? "" : get("name")) || item.service, detail, monthly: amount });
  }
  if (!lines.length) fail("No priced service lines were found in the estimate.");
  if (dollar && currency && !["USD", "CAD", "AUD"].includes(currency)) fail("The workbook mixes currencies. Export all services in one currency.");
  const sum = lines.reduce((v, x) => v + (x.monthly ?? 0), 0);
  if (totals.some(total => Math.abs(total - sum) > 0.0100001)) fail("The service charges do not match the monthly total. Check the original estimate and export it again.");
  return { name: file.name, currency, lines, total: sum, dollar };
}
