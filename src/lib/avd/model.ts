/** Windows 11 Enterprise multi-session, two independent pools in the selected Azure region.
 * All monetary values are CAD. Never round subtotals before combining pools.
 */
export const MONTH = 730;
export type Rates = {
  payg: number; reserved: number; savings: number; disk: number; files?: number;
  apps?: number; desktop?: number;
  v2?: { storage: number; iops: number; throughput: number };
};
export type RetailCard = {
  region: string; rates: Rates; pricedAt: string; cached: boolean;
  externalAvailable: boolean; warning?: string;
};
export const GUIDE_REGION = "canadacentral";

// Worked example from AVD Costing Explained, 4 November 2026.
export const GUIDE: Rates & { files: number; apps: number; desktop: number } = {
  payg: .6008, reserved: .3706476826, savings: .408908, disk: 27.6707,
  files: .2471, apps: 7.7206, desktop: 14.0375,
};

export const plans = {
  payg: "Scheduled PAYG",
  baseline: "Reserve baseline · 1 year",
  fleet: "Reserve all hosts · 1 year",
  savings: "Savings plan · 1 year",
};
export type Plan = keyof typeof plans;
export const allowances = {
  network: "Network and egress", logs: "Monitoring and logs", security: "Security",
  backup: "Backup", identity: "Identity services",
};
export const services = Object.keys(allowances) as (keyof typeof allowances)[];
// Unlike the guide's per-pool amounts, these are incremental monthly CAD
// for the entire deployment. Enter a shared charge only once.
export const additions = {
  extraNetwork: "Network connectivity",
  extraSecurity: "Security protection",
  audit: "Auditing and log retention",
  governance: "Governance",
  recovery: "Disaster recovery",
};
export const extraKeys = Object.keys(additions) as (keyof typeof additions)[];
export const poolDefaults = {
  users: 100, peak: 70, density: 8, spare: 1, business: 220, baseline: 1, profile: 30,
};
export type Pool = typeof poolDefaults;
export const defaults = {
  internal: { ...poolDefaults }, external: { ...poolDefaults },
  licensed: 80, licence: 40, active: 100, desktops: 100,
  network: 100, logs: 75, security: 50, backup: 50, identity: 25, support: 200, setup: 5000, reserve: 15,
  extraNetwork: 0, extraSecurity: 0, audit: 0, governance: 0, recovery: 0,
  plan: "payg" as Plan, v2: false,
};
export type Configuration = typeof defaults;
export type Side = "internal" | "external";

// Registered customers retain their profiles, but only distinct active users
// incur an access fee. Full desktop access already covers RemoteApp.
export function externalAccess(c: Configuration, rates: Rates) {
  const active = Math.min(c.active, c.external.users);
  const desktops = Math.min(c.desktops, active);
  const appsOnly = active - desktops;
  const desktopCost = desktops === 0 ? 0 : rates.desktop === undefined ? undefined : desktops * rates.desktop;
  const appCost = appsOnly === 0 ? 0 : rates.apps === undefined ? undefined : appsOnly * rates.apps;
  const charge = desktopCost === undefined || appCost === undefined ? undefined : desktopCost + appCost;
  return { active, desktops, charge };
}

function pricePool(c: Configuration, side: Side, rates: Rates) {
  const input = c[side];
  const { users, density, business } = input;
  const external = side === "external" ? externalAccess(c, rates) : undefined;
  const active = external?.active ?? users;
  const desktops = external?.desktops ?? 0;
  const peak = Math.min(active, input.peak);
  const spare = users ? input.spare : 0;
  const demand = Math.ceil(peak / density);
  const hosts = demand + spare;
  const baseline = Math.min(input.baseline, hosts);
  const hours = hosts * business + baseline * (MONTH - business);
  const baseHours = baseline * MONTH;
  const burstHours = hours - baseHours;
  const choices = {
    payg: hours * rates.payg,
    baseline: baseHours * rates.reserved + burstHours * rates.payg,
    fleet: hosts * MONTH * rates.reserved,
    savings: baseHours * rates.savings + burstHours * rates.payg,
  };
  const compute = choices[c.plan];
  const disks = hosts * rates.disk;
  const v2 = c.v2 ? rates.v2 : undefined;
  if (c.v2 && !v2) throw new Error("Provisioned v2 requires Azure retail rates.");
  // Each enabled pool has its own share. Apply minimums and included performance per share.
  const profiles = users ? Math.max(v2 ? 32 : 100, users * input.profile) : 0;
  const iops = v2 && users ? Math.min(102400, 3000 + profiles) : 0;
  const throughput = v2 && users ? Math.min(10340, 100 + Math.ceil(profiles / 10)) : 0;
  const perGiB = v2 ? v2.storage * MONTH : rates.files;
  if (perGiB === undefined) throw new Error("Missing provisioned v1 Azure Files price.");
  const capacityCost = profiles * perGiB;
  const iopsCost = v2 ? Math.max(0, iops - 3000) * v2.iops * MONTH : 0;
  const throughputCost = v2 ? Math.max(0, throughput - 100) * v2.throughput * MONTH : 0;
  const storage = disks + capacityCost + iopsCost + throughputCost;
  const newLicences = side === "internal" ? Math.max(0, users - c.licensed) : 0;
  if (external && external.charge === undefined) throw new Error("Missing external user access prices.");
  const access = external?.charge ?? newLicences * c.licence;
  const amounts = {} as Record<keyof typeof allowances | keyof typeof additions, number>;
  for (const key of services) amounts[key] = users ? c[key] : 0;
  const serviceTotal = services.reduce((n, key) => n + amounts[key], 0);
  const both = c.internal.users > 0 && c.external.users > 0;
  for (const key of extraKeys) {
    // Allocate any odd cent to Internal so the displayed pool charges reconcile.
    const cents = Math.round(c[key] * 100);
    const share = side === "internal" ? Math.ceil(cents / 2) : Math.floor(cents / 2);
    amounts[key] = users ? (both ? share / 100 : c[key]) : 0;
  }
  const extras = extraKeys.reduce((n, key) => n + amounts[key], 0);
  const infrastructure = compute + storage + serviceTotal + extras;
  const support = users ? c.support : 0;
  const setup = users ? c.setup : 0;
  const recurring = infrastructure + access + support;
  const reserve = infrastructure * c.reserve / 100;
  const budget = recurring + reserve;
  return {
    users, active, desktops, newLicences, peak, density, demand, spare, hosts, business, baseline, hours, baseHours, burstHours,
    choices, compute, disks, profiles, iops, throughput, capacityCost, iopsCost, throughputCost, storage, services: serviceTotal,
    ...amounts, extras, infrastructure, access, support, recurring, reserve, budget, setup, annual: budget * 12, firstYear: budget * 12 + setup,
  };
}

export function priceAvd(c: Configuration, rates: Rates) {
  const internal = pricePool(c, "internal", rates);
  const external = pricePool(c, "external", rates);
  type Numeric = Exclude<keyof typeof internal, "choices">;
  const sum = (key: Numeric) => internal[key] + external[key];
  const cost = (plan: Plan) => internal.choices[plan] + external.choices[plan];
  const perUser = sum("users") ? sum("recurring") / sum("users") : 0;
  return { internal, external, sum, cost, perUser };
}
export type Estimate = ReturnType<typeof priceAvd>;
export type Measure = Parameters<Estimate["sum"]>[0];

type BudgetLine = [string, Measure, string];
export const ledger: BudgetLine[] = [
  ["A", "compute", "Session host compute"], ["A", "disks", "P10 OS disks"],
  ["A", "capacityCost", "FSLogix capacity"], ["A", "iopsCost", "FSLogix IOPS"],
  ["A", "throughputCost", "FSLogix throughput"],
  ...services.map((key): BudgetLine => ["A", key, "Base · " + allowances[key]]),
  ...extraKeys.map((key): BudgetLine => ["A", key, "Extra · " + additions[key]]),
  ["A", "infrastructure", "Infrastructure subtotal"], ["B", "access", "User access"],
  ["C", "support", "Managed support"], ["", "recurring", "Recurring cost"],
  ["", "reserve", "Contingency on A"], ["", "budget", "Monthly budget"],
  ["", "annual", "Annual budget"], ["", "setup", "One-time setup"], ["", "firstYear", "First-year budget"],
];

// Remove binary floating-point noise at display time so an exact CAD half-cent
// rounds identically in the budget and the CSV. Calculations retain full rates.
export const displayAmount = (n: number) => Number(n.toPrecision(14));
const csvMoney = new Intl.NumberFormat("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
const cents = (n: number) => csvMoney.format(displayAmount(n));

export function avdCsv(c: Configuration, rates: Rates, asOf: string, regionName = "Canada Central") {
  const { internal: a, external: b, sum, cost } = priceAvd(c, rates);
  const rows: (string | number)[][] = [
    ["Azure Virtual Desktop", regionName, "CAD before tax", "Standard_D8s_v5", "Windows 11 multi-session"],
    ["Pricing basis", asOf, plans[c.plan], c.v2 ? "Files SSD LRS v2" : "Files Premium LRS v1"],
    ["Period", "Line", "Internal CAD", "External CAD", "Combined CAD"],
    ...ledger.map(([group, key, label]) => [
      ["annual", "firstYear", "setup"].includes(key) ? label : "Monthly",
      [group, label].filter(Boolean).join(" · "), cents(a[key]), cents(b[key]), cents(sum(key)),
    ]),
    [], ["Sizing", "Internal", "External"],
    ...(["users", "peak", "active", "desktops", "demand", "spare", "hosts", "density", "business", "baseline", "hours",
      "profiles", "iops", "throughput", "newLicences"] as const).map(k => [k, a[k], b[k]]),
    [], ["Rate card", "CAD per unit"],
    ["PAYG per VM-hour", rates.payg], ["1-year RI per hour", rates.reserved], ["1-year plan per hour", rates.savings],
    ["P10 per month", rates.disk], ["RemoteApp only per active user", rates.apps ?? "Unavailable"], ["Desktop per active user", rates.desktop ?? "Unavailable"],
    ...(!c.v2 || !rates.v2 ? [["Files v1 per GiB-month", rates.files ?? "Unavailable"]] : [
      ["Files v2 per GiB-hour", rates.v2.storage], ["Files v2 per IOPS-hour over 3000", rates.v2.iops],
      ["Files v2 per MiB/s-hour over 100", rates.v2.throughput],
    ]),
    [], ["Manual assumptions", "Value"], ["New internal licence per user", c.licence], ["Covered users", a.users - a.newLicences],
    ...services.map(k => [allowances[k] + " per pool", c[k]]), ["Support per pool", c.support], ["Setup per pool", c.setup],
    ["Reserve on infrastructure (%)", c.reserve],
    [], ["Extra monthly allowances", "CAD across all enabled pools"],
    ...extraKeys.map(k => [additions[k], c[k]]),
    ["Allocation", "Included in infrastructure only when a pool is enabled. Split equally with any odd cent assigned to Internal."],
    [], ["Compute options", "Combined CAD per month"],
    ...(Object.keys(plans) as Plan[]).map(k => [plans[k], cents(cost(k))]),
  ];
  return rows.map(row => row.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(",")).join("\r\n");
}
