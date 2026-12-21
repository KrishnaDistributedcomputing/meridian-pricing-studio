import ExcelJS from "exceljs";
import { REGIONS } from "./azure/regions";
import { projectOutcomes, type Runway } from "./calculator/outcomes";
import type { CalculatorPlan } from "./calculator-builder";
import { MODELS, quoteProblem, scenarioLine, selectedScenario } from "./calculator/comparison";
import type { Comparison, Scenario } from "./calculator/types";
import { PLAN_LABEL, type PlanOption } from "./commitment-plan";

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

function sheet(book: ExcelJS.Workbook, plan: CalculatorPlan, name: string, widths: number[], headings: string[], guide: string, showCurrency = true) {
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
  const title = banner(1, `${plan.name}    /    ${name}${showCurrency ? ` (${plan.currency})` : ""}`, NAVY, "FFFFFFFF", 46);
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

function importTerms({ terms, basis }: Comparison) {
  const account = [terms.customer, terms.agreement === "Public retail" ? "" : terms.agreement].filter(Boolean).join(" · ");
  const discount = basis?.applyDiscount
    ? `Additional discount of ${terms.discountPct}% on ${terms.discountCommitments ? "PAYG and commitments" : "PAYG only"}`
    : "Prices as exported, with no additional discount";
  return [account, discount].filter(Boolean).join(" · ");
}

function guideSheet(book: ExcelJS.Workbook, plan: CalculatorPlan, comparison: Comparison) {
  const { terms, basis } = comparison;
  const guide = sheet(book, plan, "Guide", [10, 32, 96], ["Step", "Task", "What to do"], basis
    ? "This model uses imported Azure Pricing Calculator estimates. By service identifies the source files. Use Costing to confirm your chosen estimate."
    : "Recreate your design in Azure Pricing Calculator. Comparison and By service contain planning estimates. Costing is for confirmed calculator amounts.");
  const steps = [
    ["Start an estimate", `Open the link above. Name the estimate “${plan.name}” and set the currency to ${plan.currency}. Sign in to check your negotiated pricing if available.`],
    ["Check the agreement", basis
      ? `${importTerms(comparison)}. Verify any negotiated prices already reflected in the source estimates. Never apply a discount twice.`
      : `${terms.customer || "Retail pricing"} · ${terms.agreement}. Meridian assumes ${terms.discountPct}% off ${terms.discountCommitments ? "PAYG and commitments" : "PAYG charges only"}. Check those terms with the customer. Never apply a discount twice.`],
    ["Add products", `Open Configuration and filter by line number. Search for each service in the calculator. Add the product and name it after the role. Start with ${plan.lines[0].service} in ${plan.lines[0].region}.`],
    ["Match each configuration", basis
      ? "Each copy represents one full exported configuration. The exported quantity is already included. Multiply the monthly and upfront charges per copy only by the number of copies on the canvas."
      : "Match the region, SKU, quantity, hours and licenses. Bandwidth and Log Analytics share tiers by regional meter, allocated by usage. Standard SSD caps assume even use over 730 hours per disk."],
    ["Compare purchase options", "Start with pay as you go (PAYG). For eligible charges try the one-year and three-year reservations and savings plans. Check availability for the selected SKU and region, then choose a term and billing frequency."],
    ["Review the assumptions", basis
      ? "Each commitment’s monthly equivalent equals its exported monthly charge plus the upfront charge divided by 12 or 36 months. Compare options on the same scope, currency and usage."
      : "Comparison spreads reservation prices over 12 or 36 months and assumes 730 commitment hours per month for savings plans. An upfront purchase can change your payment schedule. Check actual utilization before committing."],
    ["Verify each price", basis
      ? "Match the source file in By service to the original export. Check the charges and settings in Configuration. To fill a missing option, export a matching estimate for that purchase option from the calculator."
      : "By service identifies cached, live or stale Azure retail rates and missing prices. Check stale or unpriced items in the calculator. Confirm quota, eligibility, support and any additional costs separately."],
    ["Complete Costing", "Enter each entire line’s monthly and upfront charges in the blue cells. Include zero only when confirmed. Check both totals against your calculator estimate. Review any difference in support or other fees."],
    ["Save the result", "Export the estimate from Azure Pricing Calculator and keep that file with this workbook. You can upload Microsoft’s export under Calculator estimates in Meridian."],
  ];
  steps.forEach((step, i) => {
    const row = addLine(guide, i + 1, step);
    row.height = Math.max(48, (row.height ?? 0) + 9);
    row.getCell(2).font = { ...row.getCell(2).font, bold: true };
  });
}

function coverage(option: PlanOption, scenario: Scenario | undefined) {
  if (option === "payg") return "PAYG baseline";
  if (!scenario?.eligible) return "PAYG only";
  if (!scenario.covered) return "Term unavailable";
  return `${scenario.covered} of ${scenario.eligible} eligible parts`;
}

function styleAmounts(row: ExcelJS.Row, first: number, last: number) {
  for (let i = first; i <= last; i++) {
    const cell = row.getCell(i);
    cell.numFmt = MONEY;
    cell.alignment = { ...cell.alignment, horizontal: "right" };
    if (i === first + 1 && typeof cell.value === "number") {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDEF5EF" } };
      cell.font = { ...cell.font, bold: true, color: { argb: TEAL } };
    }
  }
}

// Even a partially matched option must never borrow charges from the PAYG export.
function importedScenario(line: Comparison["lines"][number], model: PlanOption, basis: NonNullable<Comparison["basis"]>) {
  if (!basis.files[model] || line.state.quote?.source !== "workbook") return;
  return line.scenarios.find((s) => s.model === model && s.monthly != null && (model === "payg" || s.covered >= s.eligible));
}

function comparisonSheets(book: ExcelJS.Workbook, plan: CalculatorPlan, data: Comparison, requested?: PlanOption) {
  if (data.lines.length !== plan.lines.length || data.lines.some(({ state }) => state.quote && state.quote.currency !== plan.currency)) {
    throw new Error("Refresh pricing for the current configuration and currency before exporting.");
  }
  guideSheet(book, plan, data);
  const { terms, lines, basis } = data;
  const sourceHeader = basis ? "Source / month" : "List / month";
  const summary = sheet(book, plan, "Comparison", [10, 30, 19, 19, 19, 19, 30], [
    "Option", "Purchase option", sourceHeader, "Net / month", "Net / year", "Saved / month", basis ? "Source coverage" : "Coverage",
  ], basis
    ? `Imported Azure Pricing Calculator estimates · ${importTerms(data)}. Savings are measured against net PAYG. Annual amounts assume the same usage each month.`
    : `${terms.customer || "Retail pricing"} · ${terms.agreement} · ${terms.discountPct}% off ${terms.discountCommitments ? "PAYG and commitments" : "PAYG only"} · Savings are measured against net PAYG. Annual amounts assume the same usage each month.`);
  if (requested) {
    const selected = selectedScenario(data, requested);
    const label = selected.model === requested ? PLAN_LABEL[requested] : PLAN_LABEL[requested] + " unavailable · showing PAYG";
    summary.getCell("A3").value = label + " · " + summary.getCell("A3").text;
  }
  summary.getRow(3).height = 60;
  const details = sheet(book, plan, "By service", [9, 26, 27, 26, 17, 17, 17, 26, 30], [
    "Line", "Service and role", "SKU and region", "Purchase option", sourceHeader, "Net / month", "Saved / month", "Coverage", basis ? "Calculator export" : "Retail source and date",
  ], basis
    ? "Each price comes from the named Azure Pricing Calculator file. Source amounts include amortized upfront charges for commitments. Missing options stay unpriced."
    : "Filter by option to compare lines. Uncovered charges stay on PAYG when other charges use a commitment. A dash means the price is unavailable.");
  const incomplete = lines.some(({ state }) => !state.quote);
  const stale = lines.some(({ state }) => state.quote?.source === "stale");
  MODELS.forEach((model, index) => {
    const scenario = data.scenarios.find((s) => s.model === model);
    const matched = basis ? lines.filter((line) => importedScenario(line, model, basis)).length : 0;
    const available = basis ? matched === lines.length : model === "payg" || !!scenario?.covered;
    const price = !incomplete && scenario?.monthly != null && available ? scenario : null;
    let status = incomplete ? "Unpriced lines" : coverage(model, scenario);
    if (basis) status = basis.files[model] ? `${matched} of ${lines.length} lines` : "No export";
    const row = addLine(summary, index + 1, [
      PLAN_LABEL[model], price?.list ?? "—", price?.monthly ?? "—",
      price?.monthly != null ? price.monthly * 12 : "—", price?.saving ?? "—",
      status,
    ]);
    styleAmounts(row, 3, 6);
    row.height = 42;
  });
  const note = summary.getRow(summary.rowCount + 2);
  summary.mergeCells(note.number, 1, note.number, 7);
  const flags = [incomplete && "Resolve unpriced lines before comparing totals.", stale && "Recheck stale rates before quoting."];
  note.getCell(1).value = basis
    ? "Source is the monthly equivalent from each Azure Pricing Calculator export, before any additional discount. A dash means the estimate is missing or incomplete. See By service for the source files."
    : [...flags.filter(Boolean), "The Azure Retail Prices API supplies list rates. Uncovered charges remain on PAYG. A dash marks an unavailable result. See By service for details."].join(" ");
  paint(note.getCell(1), incomplete || stale ? "FFFFF3D6" : "FFEAF3FE", NAVY, true);
  note.height = 48;

  const usedTerms = new Set(lines.flatMap(({ scenarios }) => scenarios.filter((s) => s.covered > 0).map((s) => s.model)));
  lines.forEach(({ state, scenarios }, i) => {
    const item = plan.lines[i];
    for (const model of MODELS) {
      let price = scenarios.find((s) => s.model === model);
      let status = state.quote ? coverage(model, price) : "Unpriced";
      let source = state.quote ? `${state.quote.source} · ${state.quote.fetchedAt}` : state.error || "Pricing pending";
      if (basis) {
        price = importedScenario(lines[i], model, basis);
        source = basis.files[model] ?? "—";
        status = price ? "From export" : basis.files[model] ? "Missing line" : "No export";
      } else if (state.quote && model !== "payg" && !price?.covered && usedTerms.has(model)) {
        if (price?.eligible) status = "Term unavailable · PAYG used";
        price = scenarios.find((s) => s.model === "payg");
      }
      const row = addLine(details, i + 1, [
        `${item.service} · ${item.role}`, `${item.sku} · ${item.region}`, PLAN_LABEL[model],
        price?.list ?? "—", price?.monthly ?? "—", price?.saving ?? "—", status, source,
      ]);
      styleAmounts(row, 5, 7);
    }
  });
  details.autoFilter = `A${HEADER}:I${details.rowCount}`;
}

function addNetworkDiagram(book: ExcelJS.Workbook, plan: CalculatorPlan) {
  const canvas = plan.canvas;
  if (!canvas || (!canvas.networks.length && !canvas.edges.length)) return;
  const { services, networks, edges } = canvas;
  const tab = sheet(book, plan, "Network diagram", [8, 16, 32, 21, 20, 21, 21, 21, 10, 10, 13, 21, 21], [
    "Row", "Type", "Name or path", "ID", "Region", "CIDR", "Parent VNet", "Parent ID", "X", "Y", "Costing line", "From ID", "To ID",
  ], "Logical planning only. Shapes and connections add no charges and do not change billing. X and Y record canvas positions. Follow connections from the source ID to the destination ID.", false);
  const names = new Map([...networks, ...services].map(node => [node.id, node.name]));
  const vnets = new Map(networks.filter(box => box.kind === "vnet").map(box => [box.id, box]));
  let row = 0;
  for (const box of networks) {
    const parent = box.parentId ? vnets.get(box.parentId) : undefined;
    const region = box.region || parent?.region;
    addLine(tab, ++row, [
      box.kind === "vnet" ? "VNet" : "Subnet", box.name, box.id,
      REGIONS.find(item => item.id === region)?.name ?? region ?? "", box.cidr,
      parent?.name ?? "", box.parentId ?? "", box.x, box.y,
    ]);
  }
  services.forEach((service, index) => {
    const line = plan.lines[index];
    addLine(tab, ++row, [
      "Service", service.name, service.id, line?.region ?? "", "", "", "", service.x, service.y, line ? index + 1 : "",
    ]);
  });
  for (const { from, to } of edges) {
    const path = `${names.get(from) ?? from} → ${names.get(to) ?? to}`;
    addLine(tab, ++row, ["Connection", path, "", "", "", "", "", "", "", "", from, to]);
  }
  tab.autoFilter = `A${HEADER}:M${tab.rowCount}`;
}

type OutcomeCase = Omit<Runway,"monthly"> & { unit: string };

function addOutcomes(book: ExcelJS.Workbook, plan: CalculatorPlan, comparison: Comparison | undefined, model: OutcomeCase) {
  const monthly = comparison?.scenarios.find((item) => item.model === "payg")?.monthly;
  const data = monthly == null ? null : projectOutcomes({ ...model, monthly });
  if (!data || monthly == null || !model.unit.trim()) throw new Error("Complete the outcome assumptions and PAYG pricing first.");
  const report = sheet(book, plan, "Outcomes", [11, 18, 18, 20, 20, 20, 20],
    ["Month", "Attempts", "Successes", "Phased", "Day one", "Phased to date", "Day one to date"],
    "Expected outcomes at net PAYG rates. Fixed costs apply throughout. Both models include the setup amount once. Budget scenario only.");
  for (const m of data.months) {
    const row = addLine(report, m.month, [m.demand, m.outcomes, m.staged, m.full, m.stagedCumulative, m.fullCumulative]);
    for (let j = 2; j <= 7; j++) row.getCell(j).numFmt = MONEY;
  }
  const fields = [
    ["Success unit", model.unit], ["Full monthly PAYG", monthly], ["Fixed share (%)", model.fixedPct],
    ["One-time setup", model.upfront], ["Target attempts per month", model.target], ["Opening demand (%)", model.startPct],
    ["Month at full demand", model.rampMonths], ["Success rate (%)", model.successPct], ["Contribution per success", model.value],
    ["Expected successes", data.outcomes], ["Phased cost per success", data.stagedUnit ?? "Unavailable"],
    ["Day-one cost per success", data.fullUnit ?? "Unavailable"], ["Year-one spend avoided", data.saved],
    ["Phased net contribution", data.stagedNet], ["Day-one net contribution", data.fullNet],
  ] as const;
  fields.forEach(([label,value],i) => {
    const row = report.addRow([]);
    report.mergeCells(row.number,1,row.number,3);
    report.mergeCells(row.number,4,row.number,7);
    row.height = 25;
    row.getCell(1).value = label;
    row.getCell(4).value = value;
    paint(row.getCell(1),NAVY,"FFFFFFFF",true);
    paint(row.getCell(4),i%2 ? "FFFFFFFF" : "FFF2F6FA",NAVY);
    if (typeof value === "number") row.getCell(4).numFmt = "#,##0.00####";
  });
}

/** Create a local working copy for manual calculator entry. Only Excel's total cells contain formulas. */
export async function buildCalculatorWorkbook(plan: CalculatorPlan, comparison?: Comparison, outcome?: OutcomeCase, requested?: PlanOption): Promise<Uint8Array> {
  if (!plan.lines.length) throw new Error("Add a service before exporting.");
  const book = new ExcelJS.Workbook();
  book.creator = "Meridian Pricing Studio";
  book.calcProperties.fullCalcOnLoad = true;
  if (comparison) comparisonSheets(book, plan, comparison, requested);
  const cost = sheet(book, plan, "Costing", [9, 26, 23, 29, 21, 10, 19, 19], [
    "Line", "Service", "Role", "SKU or meter", "Region", comparison?.basis ? "Copies" : "Qty", `Monthly (${plan.currency})`, `Upfront (${plan.currency})`,
  ], comparison?.basis
    ? "Choose one source estimate. Enter its confirmed monthly and upfront charges separately in blue. Use zero only when confirmed. Keep amortized amounts in Comparison."
    : "Use Configuration to recreate each line in Azure Pricing Calculator. Enter the full line costs in blue, including 0 when confirmed. Totals appear once both columns are complete.");
  const config = sheet(book, plan, "Configuration", [9, 25, 22, 26, 30, 42], [
    "Line", "Service", "Role", "SKU or meter", "Setting", "Value",
  ], comparison?.basis
    ? "Check original Azure Pricing Calculator charges and settings here. Match each line to By service for the source estimate, then verify the region, billing frequency and agreement."
    : "Match the line number to Costing. Set the region, quantity and product options in the calculator, then check the currency and pricing agreement before recording costs.");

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
    addLine(config, id, [...identity, comparison?.basis ? "Copies" : "Quantity", line.quantity]);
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
  if (outcome) addOutcomes(book, plan, comparison, outcome);
  addNetworkDiagram(book, plan);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

// Construct a separate workbook from an allowlist. Removing worksheets from
// the internal export risks retaining sensitive inputs in workbook metadata.
export async function buildPlanningQuote(plan: CalculatorPlan, data: Comparison, requested: PlanOption) {
  const issue = quoteProblem(data, requested);
  if (issue) throw new Error(issue);
  if (!plan.name.trim() || data.lines.length !== plan.lines.length ||
    data.lines.some(({state}) => state.quote?.currency !== plan.currency)) {
    throw new Error("Check the estimate name, configuration and currency before quoting.");
  }
  const book = new ExcelJS.Workbook();
  book.creator = "Meridian";
  const customer = data.terms.customer.trim();
  const basis = data.basis ? "Imported Azure Pricing Calculator charges" : "Azure Retail Prices API";
  const generated = new Date().toISOString().slice(0, 10);
  const quote = sheet(book, plan, "Planning quote", [8, 24, 23, 27, 19, 10, 24, 20], [
    "Line", "Service", "Workload", "SKU or meter", "Region", data.basis ? "Copies" : "Qty", "Price basis", "Net / month",
  ], [customer && "Prepared for " + customer, PLAN_LABEL[requested], basis, "Generated " + generated + " UTC"].filter(Boolean).join(" · "));
  quote.getRow(3).height = 54;
  function money(cell: ExcelJS.Cell, amount: number) {
    cell.value = amount || "Included";
    cell.numFmt = amount > 0 && amount < 0.005 ? "0.00E+00" : MONEY;
    cell.alignment = { ...cell.alignment, horizontal: "right" };
  }
  plan.lines.forEach((line, i) => {
    const scenario = scenarioLine(data, i, requested);
    if (scenario?.monthly == null || !Number.isFinite(scenario.monthly) || scenario.monthly < 0) throw new Error("Missing charge.");
    const parts = data.lines[i].state.quote!.parts;
    const model = parts.every(part => part.exportedPayg?.includes(requested)) ? "payg" : scenario.model;
    const mix = model !== "payg" && scenario.covered < parts.length;
    const row = addLine(quote, i + 1, [line.service, line.role, line.sku, line.region, line.quantity,
      PLAN_LABEL[model] + (mix ? " + PAYG" : ""), scenario.monthly]);
    money(row.getCell(8), scenario.monthly);
  });
  const total = quote.getRow(quote.rowCount + 1);
  quote.mergeCells(total.number, 1, total.number, 7);
  total.getCell(1).value = "Estimated monthly equivalent · " + plan.currency;
  paint(total.getCell(1), NAVY, "FFFFFFFF", true);
  paint(total.getCell(8), NAVY, "FFFFFFFF", true);
  total.height = 32;
  money(total.getCell(8), selectedScenario(data, requested).monthly!);
  function note(text: string) {
    const row = quote.getRow(quote.rowCount + 1);
    quote.mergeCells(row.number, 1, row.number, 8);
    row.getCell(1).value = text;
    paint(row.getCell(1), "FFF3F7FB", NAVY);
    row.height = 36;
  }
  note("Meridian planning estimate only. Microsoft has not issued a binding offer. Confirm pricing, availability and eligibility before purchase. Taxes, support and other charges are excluded unless itemized.");
  note("Totals use unrounded monthly charges. " + (requested === "payg" ? "Usage and rates may vary each month." :
    "Commitments are averaged over " + (requested.endsWith("-3") ? 36 : 12) + " months. Actual payment timing may differ. Uncovered usage stays on pay as you go."));
  if (data.basis) note("One copy repeats the entire exported configuration. Amounts use the supplied estimates and any modeled adjustments. Verify the original export dates and charges.");
  else {
    const dates = data.lines.map(({state}) => state.quote!.fetchedAt.slice(0, 10)).filter(Boolean).sort();
    if (dates.length) note("Azure rate lookup dates · " + [...new Set([dates[0], dates[dates.length - 1]])].join(" to ") + ". Cache dates can precede the quote date. Check negotiated pricing separately.");
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}
