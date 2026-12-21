import { aiCost, AI_MODELS } from "./ai/cost";
import { zoneCheck } from "./avd/architecture";
import { defaults, GUIDE, priceAvd } from "./avd/model";
import { calculateFabric, pilot } from "./fabric/engine";
import { projectOutcomes } from "./calculator/outcomes";

// Standalone practice data. Only the listed choices can enter a shared demo.
// Rates never enter the signed-in workspace, a retail cache or a saved estimate.
export const chapters = [
  ["design", "Architecture", "Trace a support request", "/architectures"],
  ["calculator", "Calculator", "Size the application servers", "/calculator"],
  ["commitment", "Commitments", "Compare a one-year reservation", "/guide#commitments"],
  ["ai", "AI costs", "Estimate the cost of case summaries", "/ai"],
  ["fabric", "Microsoft Fabric", "Budget for reporting", "/fabric"],
  ["avd", "Virtual desktops", "Size the support team’s desktops", "/avd#avd-pools"],
  ["recovery", "Zone failure", "Test the loss of a zone", "/avd#avd-recovery"],
  ["outcomes", "Unit costs", "Price a resolved case", "/calculator"],
  ["refresh", "Price review", "Preview a change in rates", "/estimates"],
  ["quote", "Export & share", "Hand off the estimate", "/sheets"],
] as const;
export type Chapter = typeof chapters[number][0];
export const choices = {
  vms: [2, 4, 8], hours: [176, 365, 730], reserve: [0, 1],
  calls: [500, 1000, 5000, 10000], batch: [0, 50, 100], cached: [0, 20, 50],
  cu: [4, 16, 32, 64], fabricHours: [176, 365, 730], viewers: [8, 45, 150, 475],
  peak: [40, 55, 70, 90, 100], density: [4, 8, 12], spare: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  resolved: [50, 75, 90, 100], ramp: [1, 3, 6, 12], refreshed: [0, 1],
};
export type Scenario = Record<keyof typeof choices, number>;
export const initialDemo: Scenario = {
  vms: 2, hours: 730, reserve: 0, calls: 1000, batch: 0, cached: 20, cu: 4, fabricHours: 176, viewers: 8,
  peak: 70, density: 8, spare: 1, resolved: 75, ramp: 6, refreshed: 0,
};
const keys = Object.keys(choices) as (keyof Scenario)[];
export function demoHash(chapter: Chapter, values: Scenario) {
  const params = new URLSearchParams();
  for (const key of keys) if (values[key] !== initialDemo[key]) params.set(key, String(values[key]));
  return "#" + chapter + (params.size ? "?" + params.toString() : "");
}
export function readDemo(hash: string) {
  const [id, query] = hash.replace(/^#/, "").split("?");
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
const exampleUsd = {
  [mini.meters.input]: .25, [mini.meters.cached!]: .025, [mini.meters.output!]: 2,
  [mini.batch!.input]: .125, [mini.batch!.cached!]: .0125, [mini.batch!.output]: 1,
};
export const cadPerUsd = 1.40;

export function demoQuote(v: Scenario) {
  const hourly = v.refreshed ? .20 : .214;
  const disk = v.refreshed ? 18 : 19.71;
  const payg = hourly * v.hours * v.vms;
  const reservation = 100 * v.vms;
  const compute = v.reserve ? reservation : payg;
  const disks = disk * v.vms;
  const ai = aiCost(mini, {
    requestsPerDay: v.calls, daysPerMonth: 30, inputTokens: 4000, outputTokens: 500,
    cachedPct: v.cached, batchPct: v.batch, embeddingTokens: 0,
  }, exampleUsd);
  if (!ai.priced) throw new Error("The sample AI meters need an update.");
  const fabric = calculateFabric({ ...pilot, cu: v.cu, hours: v.fabricHours, viewers: v.viewers }, {
    region: pilot.region, payg: .18, hot: .023, cool: null, cold: null, cache: null, hotDr: null,
    coolDr: null, coldDr: null, spark: null, ri1: null, ri3: null, source: "cache", pricedAt: "2026-12-21",
  });
  const avd = priceAvd({
    ...defaults, external: { ...defaults.external, users: 0 },
    internal: { ...defaults.internal, peak: v.peak, density: v.density, spare: v.spare },
  }, GUIDE).internal;
  const zone = zoneCheck(avd);
  const desktops = avd.budget / cadPerUsd;
  const setup = avd.setup / cadPerUsd;
  const monthly = compute + disks + ai.monthly + fabric.monthly + desktops;
  // Only the request-driven AI usage scales with the rollout. The customer
  // provisions the fleet, reporting and agent desktops on the first day.
  const forecast = projectOutcomes({
    monthly, upfront: setup, target: ai.monthlyRequests, startPct: 20, rampMonths: v.ramp,
    fixedPct: (monthly - ai.monthly) / monthly * 100, successPct: v.resolved, value: 0,
  })!;
  const lines = [
    { label: "Application VMs", formula: v.reserve ? v.vms + " × USD 100 / month (1 year)" : v.vms + " × " + v.hours + " h × USD " + hourly, cost: compute },
    { label: "OS disks", formula: v.vms + " × USD " + disk.toFixed(2), cost: disks },
    { label: "GPT-5 mini", formula: ai.monthlyRequests + " requests · " + v.cached + "% cached input · " + v.batch + "% Batch", cost: ai.monthly },
    { label: "Fabric capacity", formula: v.cu + " CU × " + v.fabricHours + " h × USD 0.18", cost: fabric.pool },
    { label: "OneLake", formula: "500 GB × USD 0.023", cost: fabric.storage },
    { label: "Power BI Pro", formula: fabric.seats + " seats × USD 14", cost: fabric.licenses },
    { label: "AVD monthly budget", formula: avd.hosts + " hosts · CAD " + avd.budget.toFixed(2) + " ÷ " + cadPerUsd.toFixed(2), cost: desktops },
  ];
  return { hourly, disk, payg, reservation, compute, disks, ai, fabric, avd, zone, desktops, setup, monthly, forecast, lines };
}
export function demoCsv(v: Scenario) {
  const q = demoQuote(v);
  const rows = [
    ["Meridian product demo", "Practice rates only", "Canada Central", "USD before tax"],
    ["Item", "Calculation", "Monthly USD"],
    ...q.lines.map(item => [item.label, item.formula, item.cost.toFixed(2)]),
    ["Full monthly budget", "", q.monthly.toFixed(2)],
    ["One-time setup", "CAD 5000 converted at CAD 1.40 per USD", q.setup.toFixed(2)],
    ["First year with ramp", v.ramp + " months to full volume", q.forecast.staged.toFixed(2)],
    ["Expected resolutions in year one", v.resolved + "% resolved", q.forecast.outcomes.toFixed(2)],
    ["Cost per resolution", "USD", q.forecast.stagedUnit!.toFixed(4)],
    ["AI tokens per request", "4000 input and 500 output", "30 days per month"],
    ["AVD staff", 100, "80 licensed"], ["Peak sessions", v.peak], ["Sessions per host", v.density], ["Peak spares", v.spare],
    ["Fabric authors", 2], ["Fabric viewers", v.viewers], ["Updated VM and disk rates", v.refreshed ? "Yes" : "No"],
    ["Reopen practice scenario", "https://pricing.azuretools.wiki/demo" + demoHash("quote", v)],
  ];
  return rows.map(row => row.map(value => '"' + String(value).replaceAll('"','""') + '"').join(",")).join("\r\n");
}
