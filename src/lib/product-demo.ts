import { aiCost, AI_MODELS } from "./ai/cost";
import { zoneCheck } from "./avd/architecture";
import { defaults, priceAvd } from "./avd/model";
import { calculateFabric, pilot } from "./fabric/engine";
import type { DemoPrices } from "./demo-rates";
import { projectOutcomes } from "./calculator/outcomes";

// Only assumptions can enter a link. Prices are rechecked and private workbook data stays in this tab.
export const chapters = [
  ["design", "Architecture", "Trace a support request", "/architectures"],
  ["retail-calculator", "Calculator", "Size the application servers", "/calculator"],
  ["commitment", "Commitments", "Compare a one-year reservation", "/guide#commitments"],
  ["ai", "AI costs", "Estimate the cost of case summaries", "/ai"],
  ["fabric", "Microsoft Fabric", "Budget for reporting", "/fabric"],
  ["avd", "Virtual desktops", "Size the support team’s desktops", "/avd#avd-pools"],
  ["recovery", "Zone failure", "Test the loss of a zone", "/avd#avd-recovery"],
  ["outcomes", "Unit costs", "Price a resolved case", "/calculator"],
  ["refresh", "Price review", "Preview a change in rates", "/estimates"],
  ["quote", "Export & share", "Hand off the estimate", "/estimates"],
] as const;
export type Chapter = typeof chapters[number][0];
export const choices = {
  vms: [2, 4, 8], hours: [176, 365, 730], reserve: [0, 1],
  calls: [500, 1000, 5000, 10000], batch: [0, 50, 100], cached: [0, 20, 50],
  cu: [4, 16, 32, 64], fabricHours: [176, 365, 730], viewers: [8, 45, 150, 475],
  peak: [40, 55, 70, 90, 100], density: [4, 8, 12], spare: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  resolved: [50, 75, 90, 100], ramp: [1, 3, 6, 12],
};
export type Scenario = Record<keyof typeof choices, number>;
export const initialDemo: Scenario = {
  vms: 2, hours: 730, reserve: 0, calls: 1000, batch: 0, cached: 20, cu: 4, fabricHours: 176, viewers: 8,
  peak: 70, density: 8, spare: 1, resolved: 75, ramp: 6,
};
const keys = Object.keys(choices) as (keyof Scenario)[];
export function demoHash(chapter: Chapter, values: Scenario) {
  const params = new URLSearchParams();
  for (const key of keys) if (values[key] !== initialDemo[key]) params.set(key, String(values[key]));
  return "#" + chapter + (params.size ? "?" + params.toString() : "");
}
export function readDemo(hash: string) {
  const [chapter, query] = hash.replace(/^#/, "").split("?");
  // Keep older retail links with sizing choices. Bare #calculator opens the workbook preview.
  const id = chapter === "calculator" && query ? "retail-calculator" : chapter;
  const params = new URLSearchParams(query);
  const values = { ...initialDemo };
  for (const key of keys) {
    const raw = params.getAll(key);
    const value = choices[key].find(n => String(n) === raw[0]);
    if (raw.length === 1 && value !== undefined) values[key] = value;
  }
  return { index: Math.max(0, chapters.findIndex(ch => ch[0] === id)), values };
}

const mini = AI_MODELS.find(m => m.id === "gpt-5-mini")!;
export function validPrices(prices: DemoPrices | null): prices is DemoPrices {
  if (!prices?.tokens || !prices.fabric || !prices.avd || !["live","cache"].includes(prices.source)
      || !Number.isFinite(Date.parse(prices.fetchedAt)) || prices.fabric.region !== pilot.region
      || !["eastus","canadacentral"].includes(prices.aiRegion)) return false;
  return [prices.hourly, prices.disk, prices.reservedMonthly, prices.cadPerUsd, prices.fabric.payg, prices.fabric.hot,
    prices.avd.payg, prices.avd.disk, prices.avd.files, ...[mini.meters,mini.batch!].flatMap(set =>
      [prices.tokens[set.input],prices.tokens[set.cached!],prices.tokens[set.output!]])]
    .every(n => typeof n === "number" && Number.isFinite(n) && n > 0);
}

const fxText = (n:number) => n.toLocaleString("en-US",{minimumFractionDigits:2, maximumFractionDigits:8, useGrouping:false});

export function demoQuote(v:Scenario, prices:DemoPrices, workbookMonthly:number|null = null) {
  if (!validPrices(prices)) throw Error("Azure pricing is incomplete.");
  if (workbookMonthly != null && (!Number.isFinite(workbookMonthly) || workbookMonthly <= 0)) throw Error("Invalid workbook total.");
  const { hourly, disk, reservedMonthly, cadPerUsd, tokens } = prices;
  const payg = hourly * v.hours * v.vms;
  const reservation = reservedMonthly * v.vms;
  const compute = v.reserve ? reservation : payg;
  const disks = disk * v.vms;
  const application = workbookMonthly ?? (compute + disks);
  const ai = aiCost(mini, {
    requestsPerDay: v.calls, daysPerMonth: 30, inputTokens: 4000, outputTokens: 500,
    cachedPct: v.cached, batchPct: v.batch, embeddingTokens: 0,
  }, tokens);
  if (!ai.priced) throw new Error("Missing GPT-5 mini meter.");
  const fabric = calculateFabric({ ...pilot, cu: v.cu, hours: v.fabricHours, viewers: v.viewers }, prices.fabric);
  const avd = priceAvd({
    ...defaults, external: { ...defaults.external, users: 0 },
    internal: { ...defaults.internal, peak: v.peak, density: v.density, spare: v.spare },
  }, prices.avd).internal;
  const zone = zoneCheck(avd);
  const desktops = avd.budget / cadPerUsd;
  const setup = avd.setup / cadPerUsd;
  const monthly = application + ai.monthly + fabric.monthly + desktops;
  // Only the request-driven AI usage scales with the rollout. The customer
  // provisions the fleet, reporting and agent desktops on the first day.
  const forecast = projectOutcomes({
    monthly, upfront: setup, target: ai.monthlyRequests, startPct: 20, rampMonths: v.ramp,
    fixedPct: (monthly - ai.monthly) / monthly * 100, successPct: v.resolved, value: 0,
  })!;
  const lines = [
    ...(workbookMonthly != null ? [{label:"Azure Pricing Calculator export", formula:"Application infrastructure · imported PAYG total", cost:workbookMonthly}] : [
    { label: "Application VMs", formula: v.reserve ? v.vms + " × USD " + fxText(reservedMonthly) + " / month (1 year)" : v.vms + " × " + v.hours + " h × USD " + hourly, cost: compute },
    { label: "OS disks", formula: v.vms + " × USD " + fxText(disk), cost: disks },
    ]),
    { label: "GPT-5 mini", formula: ai.monthlyRequests + " requests · " + v.cached + "% cached input · " + v.batch + "% Batch", cost: ai.monthly },
    { label: "Fabric capacity", formula: v.cu + " CU × " + v.fabricHours + " h × USD " + prices.fabric.payg, cost: fabric.pool },
    { label: "OneLake", formula: "500 GB × USD " + prices.fabric.hot, cost: fabric.storage },
    { label: "Power BI Pro", formula: fabric.seats + " seats × USD " + pilot.pro + " assumed", cost: fabric.licenses },
    { label: "AVD monthly budget", formula: avd.hosts + " hosts · CAD " + avd.budget.toFixed(2) + " ÷ " + fxText(cadPerUsd), cost: desktops },
  ];
  return { workbook:workbookMonthly!=null, application, hourly, disk, payg, reservation, compute, disks, ai, fabric, avd, zone, desktops, setup, monthly, forecast, lines };
}
export function demoCsv(v: Scenario, prices: DemoPrices, workbookMonthly: number|null = null) {
  const q = demoQuote(v,prices,workbookMonthly);
  const rows = [
    ["Meridian product demo", workbookMonthly == null ? "Azure retail prices" : "Mixed planning example", "Canada Central", "USD before tax"],
    ...(workbookMonthly == null ? [["Source","Microsoft Azure Retail Prices API", prices.source, prices.fetchedAt]] : [
      ["Application VMs and disks", "Azure Pricing Calculator export", "Fixed workbook subtotal"],
      ["Other Azure meters", "Microsoft Azure Retail Prices API", prices.source, prices.fetchedAt],
    ]),
    ["AI region",prices.aiRegion], ["AI rates per million tokens", "Input","Cached input","Output"],
    ...[mini.meters,mini.batch!].map((set,i)=>[i ? "Batch" : "Standard",prices.tokens[set.input],prices.tokens[set.cached!],prices.tokens[set.output!]]),
    ["AVD assumptions in CAD", "Licence / user", "Shared allowances / month", "Support / month", "Reserve %"],
    ["Internal pool", defaults.licence, defaults.network+defaults.logs+defaults.security+defaults.backup+defaults.identity, defaults.support, defaults.reserve],
    ["AVD Azure retail in CAD", "D8s v5 / hour", "P10 disk / month", "Azure Files / GiB-month"],
    ["Canada Central", prices.avd.payg, prices.avd.disk, prices.avd.files],
    ["Item", "Calculation", "Monthly USD"],
    ...q.lines.map(item => [item.label, item.formula, item.cost.toFixed(2)]),
    ["Full monthly budget", "", q.monthly.toFixed(2)],
    ["One-time setup", "CAD " + defaults.setup + " converted at CAD " + fxText(prices.cadPerUsd) + " per USD", q.setup.toFixed(2)],
    ["First year with ramp", v.ramp + " months to full volume", q.forecast.staged.toFixed(2)],
    ["Expected resolutions in year one", v.resolved + "% resolved", q.forecast.outcomes.toFixed(2)],
    ["Cost per resolution", "USD", q.forecast.stagedUnit!.toFixed(4)],
    ["AI tokens per request", "4000 input and 500 output", "30 days per month"],
    ["AVD staff", 100, "80 licensed"], ["Peak sessions", v.peak], ["Sessions per host", v.density], ["Peak spares", v.spare],
    ["Fabric authors", 2], ["Fabric viewers", v.viewers],
    ...(workbookMonthly == null ? [["Reopen with current rates", "https://pricing.azuretools.wiki/demo" + demoHash("quote", v)]]
      : [["Application source", "Private Azure Pricing Calculator workbook. This export contains the applied amount."]]),
  ];
  return rows.map(row => row.map(value => '"' + String(value).replaceAll('"','""') + '"').join(",")).join("\r\n");
}
