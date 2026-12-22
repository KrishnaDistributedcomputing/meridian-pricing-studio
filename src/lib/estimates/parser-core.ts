import { isSupportLine, isTotalLabel, repairShiftedRegion } from "./line-display";
import { currencyFromSymbol, decimalAdd, parseAmount } from "./money";
import type { WorkbookSheet } from "./ooxml";
import { validateCostingUrl } from "./url-validator";

export const BULK_HEADERS = [
  "EstimateName",
  "Customer",
  "Project",
  "Currency",
  "MonthlyTotal",
  "AnnualTotal",
  "UpfrontTotal",
  "CreatedUTC",
  "PriceLevel",
  "Scenario",
  "CostingURL",
  "Tags",
] as const;

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type ParsedLine = {
  lineOrder: number;
  service: string;
  label: string;
  region: string;
  sku: string;
  quantity: string | null;
  usage: string;
  licensing: string;
  term: string;
  meterIds: unknown[];
  rates: Record<string, unknown>;
  monthlyCost: string | null;
  upfrontCost: string | null;
  originalSettings: Record<string, string>;
};

export type ParsedEstimate = {
  name: string;
  customer: string;
  project: string;
  /** Tags set by the person saving the import; a calculator export never carries them. */
  businessUnit?: string;
  department?: string;
  tags: string[];
  currency: string | null;
  currencyFlag: string | null;
  monthlyTotal: string | null;
  annualTotal: string | null;
  upfrontTotal: string | null;
  createdUtc: string | null;
  priceLevel: string;
  scenario: string;
  costingUrl: string | null;
  urlError: string | null;
  supportPlan: string;
  agreement: string;
  assumptions: Record<string, string>;
  lines: ParsedLine[];
  summaryOnly: boolean;
};

export type BulkRow = {
  rowNumber: number;
  status: "valid" | "flagged" | "rejected";
  reasons: string[];
  fields: Record<string, string>;
  estimate: ParsedEstimate;
};

export type LineColumnMap = {
  sheet?: string;
  headerRow?: number;
  service?: number;
  region?: number;
  description?: number;
  monthly?: number;
  upfront?: number;
  name?: number;
};

export type ParseResult =
  | { ok: true; kind: "single"; estimate: ParsedEstimate }
  | { ok: true; kind: "bulk"; rows: BulkRow[] }
  | {
      ok: false;
      code: "corrupt" | "encrypted" | "unsupported" | "empty" | "mapping";
      error: string;
      columns?: string[];
      sample?: string[][];
      rows?: string[][];
      sheets?: string[];
      sheet?: string;
      headerRow?: number;
      mode?: "lines" | "bulk";
      suggested?: Record<string, number>;
    };

const COLUMN_ALIASES: Record<string, string[]> = {
  category: ["servicecategory", "category"],
  service: ["servicetype", "service", "product", "resource", "servicename"],
  name: ["customname", "itemname", "displayname", "name"],
  region: ["region", "location", "azureregion"],
  description: ["description", "configuration", "details", "notes", "meter", "label"],
  monthly: ["estimatedmonthlycost", "monthlycost", "monthly", "estmonthlycost", "estimatedmonthly"],
  upfront: ["estimatedupfrontcost", "upfrontcost", "upfront", "estupfrontcost", "estimatedupfront"],
  annual: ["annualcost", "estimatedannualcost", "annual"],
  currency: ["currency"],
  quantity: ["quantity", "units", "qty"],
  usage: ["usage"],
  licensing: ["licensing", "license"],
  term: ["billingoption", "pricingtier", "term"],
  sku: ["sku", "armsku", "armskuname"],
};

export function parseColumnMap(raw: string | null | undefined): LineColumnMap | null {
  if (!raw?.trim()) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const num = (key: string) => {
      const value = data[key];
      if (value == null || value === "") return undefined;
      const parsed = Number(value);
      return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
    };
    return {
      sheet: typeof data.sheet === "string" ? data.sheet : undefined,
      headerRow: num("headerRow"),
      service: num("service"),
      region: num("region"),
      description: num("description"),
      monthly: num("monthly"),
      upfront: num("upfront"),
      name: num("name"),
    };
  } catch {
    return null;
  }
}

const LABEL_MAP: Record<string, string> = {
  estimatename: "name",
  "estimate name": "name",
  name: "name",
  customer: "customer",
  project: "project",
  currency: "currency",
  monthlytotal: "monthly",
  "monthly total": "monthly",
  "monthly cost": "monthly",
  "estimated monthly cost": "monthly",
  annualtotal: "annual",
  "annual total": "annual",
  "annual cost": "annual",
  upfronttotal: "upfront",
  "upfront total": "upfront",
  "upfront cost": "upfront",
  createdutc: "created",
  "created utc": "created",
  "original pricing date": "created",
  pricelevel: "priceLevel",
  "price level": "priceLevel",
  scenario: "scenario",
  costingurl: "url",
  "costing url": "url",
  "support plan": "support",
  support: "support",
  agreement: "agreement",
  tags: "tags",
};

export function parsePaste(text: string): ParseResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, code: "empty", error: "Paste at least one saved row." };
  const delimiter = trimmed.includes("\t") ? "\t" : ",";
  return parseBulkTable(parseDelimited(trimmed, delimiter), "paste");
}

export function bulkCounts(rows: BulkRow[]): { valid: number; flagged: number; rejected: number } {
  return {
    valid: rows.filter((row) => row.status === "valid").length,
    flagged: rows.filter((row) => row.status === "flagged").length,
    rejected: rows.filter((row) => row.status === "rejected").length,
  };
}

export function classifyRow(rowNumber: number, cells: Record<string, string>): BulkRow {
  const reasons: string[] = [];
  const name = (cells.EstimateName || cells.Name || "").trim();
  const monthly = parseAmount(cells.MonthlyTotal || cells["Monthly total"] || cells["Estimated monthly cost"] || "");
  const annual = parseAmount(cells.AnnualTotal || "");
  const upfront = parseAmount(cells.UpfrontTotal || "");
  const currencyRaw = (cells.Currency || "").trim();
  let currency: string | null = null;
  let currencyFlag: string | null = null;
  if (!currencyRaw) {
    currencyFlag = "Currency is missing.";
    reasons.push(currencyFlag);
  } else if (/^[A-Za-z]{3}$/.test(currencyRaw)) {
    currency = currencyRaw.toUpperCase();
  } else {
    currencyFlag = `Currency "${currencyRaw}" is not a 3-letter code.`;
    reasons.push(currencyFlag);
  }
  if (!name) reasons.push("EstimateName is required.");
  let monthlyTotal: string | null = null;
  if ("blank" in monthly) reasons.push("MonthlyTotal is required. Use 0 when the monthly cost is zero.");
  else if (!monthly.ok) reasons.push("MonthlyTotal is not a number.");
  else {
    monthlyTotal = monthly.value;
    if (!currency && monthly.symbol) {
      currencyFlag = `Currency symbol "${monthly.symbol}" needs a 3-letter code.`;
      reasons.push(currencyFlag);
    }
  }
  if (!("blank" in annual) && !annual.ok) reasons.push("AnnualTotal is not a number. Leave it blank if it is unknown.");
  if (!("blank" in upfront) && !upfront.ok) reasons.push("UpfrontTotal is not a number. Leave it blank if it is unknown.");
  const urlRaw = cells.CostingURL || cells["Costing URL"] || "";
  const urlCheck = validateCostingUrl(urlRaw);
  let costingUrl: string | null = null;
  let urlError: string | null = null;
  if (!urlCheck.ok) {
    urlError = urlCheck.error;
    reasons.push(`CostingURL: ${urlCheck.error}`);
  } else if (!urlCheck.blank) costingUrl = urlCheck.url;
  const conflict = inferCurrency(currencyRaw, [], [monthly, annual, upfront]) === null;
  if (conflict) reasons.push("Use one currency for all charges in an estimate.");
  const hard = conflict || !name || "blank" in monthly || !monthly.ok || (!("blank" in annual) && !annual.ok) || (!("blank" in upfront) && !upfront.ok);
  const status = hard ? "rejected" : reasons.length ? "flagged" : "valid";
  return {
    rowNumber,
    status,
    reasons,
    fields: { ...cells },
    estimate: {
      name,
      customer: (cells.Customer || "").trim(),
      project: (cells.Project || "").trim(),
      tags: (cells.Tags || "").split(/[;,]/).map((tag) => tag.trim()).filter(Boolean),
      currency,
      currencyFlag,
      monthlyTotal,
      annualTotal: "blank" in annual || !annual.ok ? null : annual.value,
      upfrontTotal: "blank" in upfront || !upfront.ok ? null : upfront.value,
      createdUtc: (cells.CreatedUTC || "").trim() || null,
      priceLevel: (cells.PriceLevel || "").trim(),
      scenario: (cells.Scenario || "").trim(),
      costingUrl,
      urlError,
      supportPlan: "",
      agreement: "",
      assumptions: {},
      lines: [],
      summaryOnly: true,
    },
  };
}

export function parseBulkTable(rows: string[][], source: string): ParseResult {
  const headerIndex = rows.findIndex((row) => isBulkHeader(row));
  if (headerIndex < 0) {
    if (source === "csv" || source === "paste") {
      return { ok: false, code: "mapping", error: "The first row needs the Meridian column names, starting with EstimateName and MonthlyTotal.", columns: rows[0] ?? [], sample: rows.slice(0, 4), rows, mode: "bulk" };
    }
    return { ok: false, code: "mapping", error: "The workbook layout was not recognized. Map the columns or upload the Meridian template.", columns: rows[0] ?? [], sample: rows.slice(0, 4), rows, mode: "bulk" };
  }
  const headers = rows[headerIndex].map((cell) => cell.trim());
  const parsed: BulkRow[] = [];
  rows.slice(headerIndex + 1).forEach((row, offset) => {
    if (row.every((cell) => !cell.trim())) return;
    const cells: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (header) cells[header] = row[index] ?? "";
    });
    const result = classifyRow(headerIndex + offset + 2, cells);
    if (row.slice(headers.length).some(value => value.trim())) {
      result.status = "rejected";
      result.reasons.push("Extra columns found. Quote amounts that contain commas.");
    }
    parsed.push(result);
  });
  return { ok: true, kind: "bulk", rows: parsed };
}

export function parseCalculatorWorkbook(fileName: string, sheets: WorkbookSheet[], columnMap: LineColumnMap | null, strict = false): ParseResult {
  const detected = sheets.map((sheet) => ({ sheet, ...detectHeader(sheet.rows) }));
  detected.sort((left, right) => right.score + sheetBias(right.sheet.name) - (left.score + sheetBias(left.sheet.name)));
  const chosen = (columnMap?.sheet ? detected.find((item) => item.sheet.name === columnMap.sheet) : undefined) ?? detected[0];
  if (!chosen) return { ok: false, code: "empty", error: "This workbook has no estimate total or line items. Nothing was saved." };
  const headerAt = columnMap?.headerRow != null ? columnMap.headerRow - 1 : chosen.headerAt;
  const fields = columnMap
    ? {
        service: columnMap.service,
        region: columnMap.region,
        description: columnMap.description,
        monthly: columnMap.monthly,
        upfront: columnMap.upfront,
        name: columnMap.name,
      }
    : chosen.fields;
  const header = chosen.sheet.rows[headerAt] ?? [];
  const descriptive = [fields.service, fields.description, fields.name, fields.region].some((index) => index != null);
  if (fields.monthly == null || !descriptive || headerAt < 0 || headerAt >= chosen.sheet.rows.length) {
    return mappingResult(sheets, chosen.sheet, chosen.headerAt, chosen.fields);
  }
  const meta: Record<string, string> = {};
  chosen.sheet.rows.slice(0, headerAt).forEach((row) => {
    const label = normalize(row[0] ?? "");
    const field = LABEL_MAP[label];
    if (field && row[1]?.trim()) meta[field] = row[1].trim();
    else if (!meta.name && usableTitle(row.filter((cell) => cell.trim()).join(" "))) meta.name = row.filter((cell) => cell.trim()).join(" ").trim();
    const code = row.join(" ").match(/\b(USD|CAD|EUR|GBP|AUD|INR|JPY|CHF|BRL|SGD|SEK|NOK|NZD)\b/);
    if (code && !meta.currency) meta.currency = code[1];
  });
  const built = collectLines(header, chosen.sheet.rows.slice(headerAt + 1), fields);
  const amounts = [...built.moneyText, meta.monthly || "", meta.upfront || "", meta.annual || ""].map(parseAmount);
  if (amounts.some(item => "ok" in item && !item.ok)) return invalidCharges();
  const inferred = inferCurrency(meta.currency || "", built.currencies, amounts, !strict);
  if (inferred == null) return mixedCurrencies();
  const monthly = parseAmount(meta.monthly || built.totalMonthly || "");
  const monthlyTotal = "blank" in monthly || !monthly.ok ? sumCharges(built.lines, built.supportCosts, "monthlyCost") : monthly.value;
  const name = meta.name || fileName.replace(/\.(xlsx|xls|csv)$/i, "");
  if (!name || !monthlyTotal) return mappingResult(sheets, chosen.sheet, headerAt, fields);
  let currency: string | null = null;
  let currencyFlag: string | null = null;
  if (/^[A-Za-z]{3}$/.test(inferred)) currency = inferred.toUpperCase();
  else if (inferred) currencyFlag = `Currency "${inferred}" is not a 3-letter code.`;
  else currencyFlag = "Currency is missing.";
  const annual = parseAmount(meta.annual || annualFromMonthly(monthlyTotal));
  const upfront = parseAmount(meta.upfront || built.totalUpfront || sumCharges(built.lines, built.supportCosts, "upfrontCost") || (strict ? "" : "0"));
  const urlCheck = validateCostingUrl(meta.url || "");
  return {
    ok: true,
    kind: "single",
    estimate: {
      name,
      customer: meta.customer || "",
      project: meta.project || "",
      tags: (meta.tags || "").split(/[;,]/).map((tag) => tag.trim()).filter(Boolean),
      currency,
      currencyFlag,
      monthlyTotal,
      annualTotal: "blank" in annual || !annual.ok ? null : annual.value,
      upfrontTotal: "blank" in upfront || !upfront.ok ? null : upfront.value,
      createdUtc: meta.created || built.created || null,
      priceLevel: meta.priceLevel || "",
      scenario: meta.scenario || "",
      costingUrl: urlCheck.ok && !urlCheck.blank ? urlCheck.url : null,
      urlError: urlCheck.ok ? null : urlCheck.error,
      supportPlan: meta.support || built.support,
      agreement: meta.agreement || built.agreement,
      assumptions: built.disclaimer ? { disclaimer: built.disclaimer } : {},
      lines: built.lines,
      summaryOnly: built.lines.length === 0,
    },
  };
}

// A billing estimate must be traceable to one Calculator export. The general
// importer can infer totals for draft workbooks, but this path cannot.
export function parseBillingWorkbook(sheets: WorkbookSheet[]): ParsedEstimate {
  const matches = sheets.map(sheet => ({ sheet, ...detectHeader(sheet.rows) })).filter(item => item.score > 0);
  if (matches.length !== 1) throw Error("Export one itemized estimate per workbook.");
  const { sheet, headerAt, fields } = matches[0];
  if (fields.monthly == null || fields.upfront == null || fields.service == null)
    throw Error("Include service type, monthly and upfront columns.");
  const body = sheet.rows.slice(headerAt + 1);
  const at = { service: fields.service, name: fields.name ?? -1, description: fields.description ?? -1 };
  const totals = body.filter(row => footerKind(row, at) === "total");
  if (totals.length !== 1 || body.some(row => matchHeader(row).score > 0))
    throw Error("Export one itemized estimate with a single total row.");
  const parsed = parseCalculatorWorkbook("Estimate.xlsx", [sheet], null, true);
  if (!parsed.ok) throw Error(parsed.error);
  if (parsed.kind !== "single" || !parsed.estimate.lines.length) throw Error("Include itemized service charges.");
  const estimate = parsed.estimate;
  const codes: string[] = [];
  const money: ReturnType<typeof parseAmount>[] = [];
  const charge = (raw: string) => {
    const amount = parseAmount(raw);
    if (!("ok" in amount) || !amount.ok || amount.value.startsWith("-") ||
        !Number.isSafeInteger(Math.round(Number(amount.value) * 100)))
      throw Error("Check that each monthly and upfront charge has a nonnegative amount. Enter 0 for no charge.");
    money.push(amount);
    return amount.value;
  };
  const monthly = charge(cell(totals[0], fields.monthly));
  const upfront = charge(cell(totals[0], fields.upfront));
  for (const row of sheet.rows.slice(0, headerAt)) {
    const key = LABEL_MAP[normalize(row[0] ?? "")];
    const raw = cell(row, 1);
    if (!raw) continue;
    if (key === "currency") codes.push(raw);
    if (key === "monthly" || key === "upfront") {
      const total = key === "monthly" ? monthly : upfront;
      if (decimalAdd([charge(raw)]) !== decimalAdd([total]))
        throw Error("Summary and itemized totals disagree. Export the estimate again.");
    }
  }
  for (const row of body) {
    const kind = footerKind(row, at);
    const m = cell(row, fields.monthly);
    const u = cell(row, fields.upfront);
    if (!m && !u && (kind || !cell(row, at.service))) continue;
    if (kind === "skip" || kind === "license" || (!kind && !cell(row, at.service)))
      throw Error("Check the service name for every charge.");
    const code = cell(row, fields.currency ?? -1);
    if (code) codes.push(code);
    if (kind === "total") continue;
    const monthlyCost = charge(m);
    // The Calculator leaves the upfront field empty on monthly support plans.
    // Reconciliation below still requires an explicit upfront total for the estimate.
    const upfrontCost = kind === "support" && "blank" in parseAmount(u) ? "0" : charge(u);
    if (kind === "support") {
      estimate.lines.push({
        lineOrder: estimate.lines.length + 1, service: "Support", label: estimate.supportPlan,
        sku: "", region: "", quantity: null, usage: "", licensing: "", term: "",
        meterIds: [], rates: {}, originalSettings: {}, monthlyCost, upfrontCost,
      });
    }
  }
  const inferred = inferCurrency(estimate.currency ?? "", codes, money, false);
  if (inferred === null || codes.some(code => !/^[a-z]{3}$/i.test(code)))
    throw Error("Use one currency across the entire estimate.");
  if (!estimate.currency && money.some(a => "ok" in a && a.ok && a.symbol === "$"))
    estimate.currencyFlag = "Ambiguous dollar sign.";
  for (const [key, total] of [["monthlyCost", monthly], ["upfrontCost", upfront]] as const) {
    const values = estimate.lines.map(line => line[key]);
    if (values.some(value => value == null) || cents(decimalAdd(values as string[])) !== cents(total))
      throw Error("Service and support charges must add up to the monthly and upfront totals.");
  }
  if (Number(monthly) <= 0 && Number(upfront) <= 0) throw Error("The estimate needs a positive charge.");
  return { ...estimate, monthlyTotal: monthly, upfrontTotal: upfront };
}

// Round only after adding all original decimal values, including fractional cents.
function cents(value: string): bigint {
  const [whole, fraction = ""] = value.split(".");
  const scaled = BigInt(whole + fraction.padEnd(3, "0").slice(0, 3));
  return (scaled + BigInt(5)) / BigInt(10);
}

function mappingResult(sheets: WorkbookSheet[], sheet: WorkbookSheet, headerAt: number, fields: Record<string, number | undefined>): ParseResult {
  const candidate = headerAt >= 0 ? headerAt : candidateHeader(sheet.rows);
  const columns = sheet.rows[candidate] ?? [];
  const sample = sheet.rows.slice(candidate + 1).filter((row) => row.some((cell) => cell.trim())).slice(0, 5);
  const suggested: Record<string, number> = {};
  for (const [key, index] of Object.entries(fields)) if (index != null) suggested[key] = index;
  return {
    ok: false,
    code: "mapping",
    error: "The workbook layout was not recognized. Map the columns or export it again from Azure Pricing Calculator.",
    columns,
    sample,
    sheets: sheets.map((item) => item.name),
    sheet: sheet.name,
    headerRow: candidate + 1,
    mode: "lines",
    suggested,
  };
}

function detectHeader(rows: string[][]): { headerAt: number; score: number; fields: Record<string, number | undefined> } {
  let best = { headerAt: -1, score: 0, fields: {} as Record<string, number | undefined> };
  rows.slice(0, 30).forEach((row, index) => {
    const matched = matchHeader(row);
    if (matched.score > best.score) best = { headerAt: index, score: matched.score, fields: matched.fields };
  });
  return best;
}

function matchHeader(row: string[]): { score: number; fields: Record<string, number | undefined> } {
  const keys = row.map((cell) => normalize(cell));
  const fields: Record<string, number | undefined> = {};
  for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
    const index = keys.findIndex((key) => aliases.includes(key));
    if (index >= 0) fields[field] = index;
  }
  const descriptive = fields.service != null || fields.description != null || fields.name != null || fields.category != null;
  const money = fields.monthly != null || fields.upfront != null;
  return { score: descriptive && money ? Object.values(fields).filter((index) => index != null).length : 0, fields };
}

function candidateHeader(rows: string[][]): number {
  let best = 0;
  let width = -1;
  rows.slice(0, 30).forEach((row, index) => {
    const filled = row.filter((cell) => cell.trim()).length;
    if (filled > width) {
      width = filled;
      best = index;
    }
  });
  return best;
}

function sheetBias(name: string): number {
  const key = normalize(name);
  if (key === "yourestimate") return 5;
  if (key === "estimate" || key === "estimates") return 3;
  if (key === "cover" || key === "notes") return -4;
  return 0;
}

function usableTitle(text: string): boolean {
  const key = normalize(text);
  if (!key || text.trim().length > 120) return false;
  return !["estimate", "yourestimate", "exportedestimate", "azurepricingcalculator"].includes(key) && !key.startsWith("exported");
}

type Charges = Pick<ParsedLine, "monthlyCost" | "upfrontCost">;

function sumCharges(lines: Charges[], support: Charges[], key: keyof Charges): string | null {
  const amounts = [...lines, ...support].map(row => row[key]).filter((v): v is string => v != null);
  return amounts.length ? decimalAdd(amounts) : null;
}

function charges(monthly: ReturnType<typeof parseAmount>, upfront: ReturnType<typeof parseAmount>): Charges {
  return {
    monthlyCost: "blank" in monthly || !monthly.ok ? null : monthly.value,
    upfrontCost: "blank" in upfront || !upfront.ok ? null : upfront.value,
  };
}

function collectLines(header: string[], body: string[][], fields: Record<string, number | undefined>): {
  lines: ParsedLine[];
  support: string;
  supportCosts: Charges[];
  agreement: string;
  totalMonthly: string;
  totalUpfront: string;
  disclaimer: string;
  moneyText: string[];
  currencies: string[];
  created: string;
} {
  const at = {
    service: fields.service ?? fields.category ?? -1,
    name: fields.name ?? -1,
    description: fields.description ?? -1,
    region: fields.region ?? -1,
    sku: fields.sku ?? -1,
    quantity: fields.quantity ?? -1,
    usage: fields.usage ?? -1,
    licensing: fields.licensing ?? -1,
    term: fields.term ?? -1,
    monthly: fields.monthly ?? -1,
    upfront: fields.upfront ?? -1,
    currency: fields.currency ?? -1,
  };
  const lines: ParsedLine[] = [];
  let support = "";
  const supportCosts: Charges[] = [];
  let agreement = "";
  let totalMonthly = "";
  let totalUpfront = "";
  let disclaimer = "";
  let created = "";
  const moneyText: string[] = [];
  const currencies: string[] = [];
  body.forEach((row) => {
    if (row.every((value) => !value.trim())) return;
    const stamp = createdStamp(row.join(" "));
    if (stamp) {
      created = created || stamp;
      return;
    }
    const kind = footerKind(row, at);
    const monthlyText = cell(row, at.monthly);
    const upfrontText = cell(row, at.upfront);
    if (kind !== "license" && kind !== "skip" && (kind || at.service < 0 || cell(row, at.service))) {
      if (monthlyText) moneyText.push(monthlyText);
      if (upfrontText) moneyText.push(upfrontText);
      const currency = cell(row, at.currency);
      if (currency) currencies.push(currency);
    }
    if (kind === "support") {
      const note = [cell(row, at.name), cell(row, at.description)].map((value) => value.trim()).find((value) => value && value !== "0" && !/^\$?0(\.0+)?$/.test(value));
      support = note || support || "Support";
      supportCosts.push(charges(parseAmount(monthlyText), parseAmount(upfrontText)));
      return;
    }
    if (kind === "license") {
      agreement = row.map((value) => value.trim()).filter(Boolean).slice(1).join(" ") || cell(row, at.description);
      return;
    }
    if (kind === "total") {
      // The quantity and upfront columns may both be numeric even when the
      // monthly total is blank. Fall back to summing only monthly charges.
      totalMonthly = totalMonthly || monthlyText;
      totalUpfront = totalUpfront || upfrontText;
      return;
    }
    if (kind === "skip") {
      if (!disclaimer) disclaimer = row.map((value) => value.trim()).filter(Boolean).join(" ").slice(0, 240);
      return;
    }
    // The calculator's footer has rows with no service: the agreement, blank spacers
    // and a bare total. They are not line items.
    if (at.service >= 0 && !cell(row, at.service)) {
      const text = row.map((value) => value.trim()).filter(Boolean).join(" ");
      if (/agreement|\(MCA\)|\(EA\)|CSP|pay-as-you-go/i.test(text)) agreement = agreement || text;
      else if (!totalMonthly && monthlyText && monthlyOrNumber(row)) totalMonthly = monthlyText;
      return;
    }
    const monthly = parseAmount(monthlyText);
    const upfront = parseAmount(upfrontText);
    const quantity = parseAmount(cell(row, at.quantity));
    const custom = cell(row, at.name);
    const description = cell(row, at.description);
    const original: Record<string, string> = {};
    header.forEach((name, position) => {
      if (name.trim()) original[name.trim()] = row[position] ?? "";
    });
    const repaired = repairShiftedRegion({
      service: cell(row, at.service),
      label: [custom, description].filter(Boolean).join(" — "),
      region: cell(row, at.region),
    });
    lines.push({
      lineOrder: lines.length + 1,
      service: repaired.service,
      label: repaired.label,
      region: repaired.region,
      sku: cell(row, at.sku),
      quantity: "blank" in quantity || !quantity.ok ? null : quantity.value,
      usage: cell(row, at.usage),
      licensing: cell(row, at.licensing),
      term: cell(row, at.term),
      meterIds: [],
      rates: {},
      ...charges(monthly, upfront),
      originalSettings: original,
    });
  });
  return { lines, support, supportCosts, agreement, totalMonthly, totalUpfront, disclaimer, moneyText, currencies, created };
}

function monthlyOrNumber(row: string[]): string {
  const values = row.map((value) => value.trim()).filter(Boolean);
  if (values.length !== 1) return "";
  const amount = parseAmount(values[0]);
  return !("blank" in amount) && amount.ok ? values[0] : "";
}

/** "This estimate was created at 8/12/2026 4:06:49 PM UTC." -> ISO time. */
export function createdStamp(text: string): string {
  const match = text.match(/created (?:at|on)\s+(.+?)\s*\.?\s*$/i);
  if (!match) return "";
  const when = new Date(match[1].replace(/\.$/, ""));
  return Number.isNaN(when.getTime()) ? "" : when.toISOString();
}

/** Twelve months of the monthly total, kept as an exact decimal string. */
export function annualFromMonthly(monthly: string): string {
  return decimalAdd(Array.from({ length: 12 }, () => monthly));
}

function footerKind(row: string[], at: { service: number; name: number; description: number }): "support" | "license" | "total" | "skip" | null {
  const first = normalize(row[0] ?? "");
  const service = normalize(cell(row, at.service));
  const blob = normalize(row.filter((value) => value.trim()).join(" "));
  if (first.startsWith("disclaimer") || blob.startsWith("disclaimer")) return "skip";
  if (first === "support" || first.startsWith("support") || isSupportLine({ service: cell(row, at.service) }) || service === "support") return "support";
  if (first.startsWith("licensing")) return "license";
  if (isTotalLabel(first) || isTotalLabel(service)) return "total";
  if (row.filter((value) => value.trim()).length === 1 && (row.find((value) => value.trim()) ?? "").length > 180) return "skip";
  return null;
}

// Only monetary cells can identify the currency. The workbook reader already
// prefixes formatted amounts. A date, quantity or note may use another format.
function inferCurrency(explicit: string, currencies: string[], amounts: ReturnType<typeof parseAmount>[], assumeUsd = true): string | null {
  const codes = new Set<string>();
  let dollar = false;
  function observe(symbol: string | null) {
    if (symbol === "$") { dollar = true; return; }
    const code = currencyFromSymbol(symbol);
    if (code) codes.add(code);
  }
  observe(explicit);
  currencies.forEach(observe);
  for (const item of amounts) if ("ok" in item && item.ok) observe(item.symbol);
  if (codes.size > 1) return null;
  const [code] = codes;
  if (dollar && code && ["EUR", "GBP", "INR", "JPY"].includes(code)) return null;
  return code ?? (dollar && assumeUsd ? "USD" : explicit.trim());
}

function mixedCurrencies(): ParseResult {
  return { ok: false, code: "mapping", error: "This estimate mixes currencies. Use one currency per estimate." };
}

function invalidCharges(): ParseResult {
  return { ok: false, code: "mapping", error: "A charge is not a valid amount. Check the decimal and grouping separators before importing." };
}

function cell(row: string[], index: number): string {
  return index >= 0 ? (row[index] ?? "").trim() : "";
}

export function isBulkHeader(row: string[]): boolean {
  const names = row.map((cell) => cell.trim().toLowerCase());
  return names.includes("estimatename") && names.includes("monthlytotal");
}

export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === delimiter) {
      row.push(field.trim());
      field = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += char;
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

export function parseJsonUpload(text: string, fileName: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, code: "corrupt", error: "That JSON file could not be read." };
  }
  if (Array.isArray(data)) {
    const rows = data.map((item, index) => classifyRow(index + 2, jsonCells(item)));
    if (!rows.length) return { ok: false, code: "empty", error: "This JSON file has no estimates." };
    return { ok: true, kind: "bulk", rows };
  }
  if (!data || typeof data !== "object") return { ok: false, code: "unsupported", error: "This JSON file is not a costing sheet." };
  const record = data as Record<string, unknown>;
  const nested = record.estimates ?? record.rows;
  const cells = jsonCells(record);
  if (Array.isArray(nested) && !cells.EstimateName && !cells.MonthlyTotal) {
    const rows = nested.map((item, index) => classifyRow(index + 2, jsonCells(item)));
    return { ok: true, kind: "bulk", rows };
  }
  const { lines, support, supportCosts, total, currencies, amounts } = jsonLines(record.lines ?? record.items ?? record.resources);
  amounts.push(...[cells.MonthlyTotal, cells.AnnualTotal, cells.UpfrontTotal].map(value => parseAmount(value || "")));
  if (amounts.some(item => "ok" in item && !item.ok)) return invalidCharges();
  const currencyRaw = inferCurrency(cells.Currency || "", currencies, amounts);
  if (currencyRaw == null) return mixedCurrencies();
  const monthly = parseAmount(cells.MonthlyTotal || total?.monthlyCost || "");
  const monthlyTotal = "blank" in monthly || !monthly.ok ? sumCharges(lines, supportCosts, "monthlyCost") : monthly.value;
  const name = cells.EstimateName || fileName.replace(/\.json$/i, "");
  if (!name || !monthlyTotal) {
    return { ok: false, code: "mapping", error: "This JSON file needs an estimate name and a monthly total." };
  }
  let currency: string | null = null;
  let currencyFlag: string | null = null;
  if (/^[A-Za-z]{3}$/.test(currencyRaw)) currency = currencyRaw.toUpperCase();
  else if (currencyRaw) currencyFlag = `Currency "${currencyRaw}" is not a 3-letter code.`;
  else currencyFlag = "Currency is missing.";
  const annual = parseAmount(cells.AnnualTotal || annualFromMonthly(monthlyTotal));
  const upfront = parseAmount(cells.UpfrontTotal || total?.upfrontCost || sumCharges(lines, supportCosts, "upfrontCost") || "");
  const urlCheck = validateCostingUrl(cells.CostingURL || "");
  return {
    ok: true,
    kind: "single",
    estimate: {
      name,
      customer: cells.Customer || "",
      project: cells.Project || "",
      tags: (cells.Tags || "").split(/[;,]/).map((tag) => tag.trim()).filter(Boolean),
      currency,
      currencyFlag,
      monthlyTotal,
      annualTotal: "blank" in annual || !annual.ok ? null : annual.value,
      upfrontTotal: "blank" in upfront || !upfront.ok ? null : upfront.value,
      createdUtc: cells.CreatedUTC || null,
      priceLevel: cells.PriceLevel || "",
      scenario: cells.Scenario || "",
      costingUrl: urlCheck.ok && !urlCheck.blank ? urlCheck.url : null,
      urlError: urlCheck.ok ? null : urlCheck.error,
      supportPlan: support,
      agreement: "",
      assumptions: {},
      lines,
      summaryOnly: lines.length === 0,
    },
  };
}

function jsonCells(item: unknown): Record<string, string> {
  if (!item || typeof item !== "object" || Array.isArray(item)) return {};
  const aliases: Record<string, string> = {
    name: "EstimateName",
    estimatename: "EstimateName",
    customer: "Customer",
    project: "Project",
    currency: "Currency",
    monthlytotal: "MonthlyTotal",
    monthlycost: "MonthlyTotal",
    monthly: "MonthlyTotal",
    annualtotal: "AnnualTotal",
    upfronttotal: "UpfrontTotal",
    costingurl: "CostingURL",
    url: "CostingURL",
    tags: "Tags",
    scenario: "Scenario",
    pricelevel: "PriceLevel",
    createdutc: "CreatedUTC",
  };
  const cells: Record<string, string> = {};
  for (const [key, value] of Object.entries(item as Record<string, unknown>)) {
    if (value == null || typeof value === "object") continue;
    const target = aliases[key.toLowerCase()];
    if (target && cells[target] == null) cells[target] = String(value);
  }
  return cells;
}

function jsonLines(value: unknown) {
  const lines: ParsedLine[] = [];
  const supportCosts: Charges[] = [];
  let support = "";
  let total: Charges | undefined;
  const currencies: string[] = [];
  const amounts: ReturnType<typeof parseAmount>[] = [];
  if (!Array.isArray(value)) return { lines, supportCosts, support, total, currencies, amounts };
  value.forEach((item) => {
    if (!item || typeof item !== "object") return;
    const row = item as Record<string, unknown>;
    const monthly = parseAmount(String(row.monthlyCost ?? row.monthly ?? row.MonthlyTotal ?? ""));
    const upfront = parseAmount(String(row.upfrontCost ?? row.upfront ?? ""));
    amounts.push(monthly, upfront);
    currencies.push(String(row.currency ?? row.currencyCode ?? row.Currency ?? ""));
    const quantity = parseAmount(String(row.quantity ?? ""));
    const repaired = repairShiftedRegion({
      service: String(row.service ?? row.serviceName ?? ""),
      label: String(row.label ?? row.description ?? row.name ?? ""),
      region: String(row.region ?? ""),
    });
    if (isTotalLabel(repaired.service)) {
      total ??= charges(monthly, upfront);
      return;
    }
    if (isSupportLine(repaired)) {
      support = repaired.label || support || repaired.service;
      supportCosts.push(charges(monthly, upfront));
      return;
    }
    lines.push({
      lineOrder: lines.length + 1,
      service: repaired.service,
      label: repaired.label,
      region: repaired.region,
      sku: String(row.sku ?? row.armSkuName ?? ""),
      quantity: "blank" in quantity || !quantity.ok ? null : quantity.value,
      usage: String(row.usage ?? ""),
      licensing: String(row.licensing ?? ""),
      term: String(row.term ?? ""),
      meterIds: [],
      rates: {},
      ...charges(monthly, upfront),
      originalSettings: {},
    });
  });
  return { lines, supportCosts, support, total, currencies, amounts };
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export { XLSX_MIME };
