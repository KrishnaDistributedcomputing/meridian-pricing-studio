import { costSheet } from "../pricing/engine";
import type { EstimateDocument, SheetCost } from "../pricing/types";
import { forecast } from "./forecast";
import { commitmentCoverage, SCHEDULED_HOURS } from "./optimize";
import { environmentOf, isHourly, planOf } from "./plan";
import { showback } from "./showback";

export type CheckStatus = "pass" | "warn" | "fail";
export type CheckArea = "Accountability" | "Cost control" | "Optimization" | "Platform baseline" | "Estimate quality";

/** The FinOps Framework lifecycle Microsoft uses: Inform, Optimize, Operate. */
export type LifecyclePhase = "Inform" | "Optimize" | "Operate";

export const LIFECYCLE: { id: LifecyclePhase; summary: string }[] = [
  { id: "Inform", summary: "Cost visibility and shared accountability: allocation, budgeting and forecasting." },
  { id: "Optimize", summary: "Less waste and better rates: usage, rate and licence optimization." },
  { id: "Operate", summary: "Guardrails and standards that keep cost decisions aligned with the business." },
];

export type ReadinessCheck = {
  id: string;
  area: CheckArea;
  phase: LifecyclePhase;
  /** The Microsoft guidance the check comes from: Well-Architected cost checklist items and FinOps capabilities. */
  refs: string[];
  title: string;
  status: CheckStatus;
  finding: string;
  action: string;
};

/** FinOps maturity, as the FinOps Framework describes it: crawl, walk, run. */
export type Maturity = "Crawl" | "Walk" | "Run";

export type Readiness = {
  checks: ReadinessCheck[];
  score: number;
  passed: number;
  maturity: Maturity;
};

const META: Record<string, { phase: LifecyclePhase; refs: string[] }> = {
  owner: { phase: "Inform", refs: ["CO:01 Financial responsibility", "FinOps: Allocation"] },
  "cost-centre": { phase: "Inform", refs: ["CO:03 Collect and review cost data", "FinOps: Allocation"] },
  tags: { phase: "Operate", refs: ["Tag shared resources", "Enforce with Azure Policy"] },
  environment: { phase: "Inform", refs: ["CO:08 Optimize environment costs", "FinOps: Allocation"] },
  budget: { phase: "Inform", refs: ["CO:04 Set spending guardrails", "FinOps: Budgeting"] },
  waves: { phase: "Inform", refs: ["CO:02 Cost model", "FinOps: Forecasting"] },
  unit: { phase: "Inform", refs: ["FinOps: Unit economics", "Business value drives technology decisions"] },
  commitment: { phase: "Optimize", refs: ["CO:05 Get the best rates", "FinOps: Rate optimization"] },
  schedule: { phase: "Optimize", refs: ["CO:08 Optimize environment costs", "FinOps: Usage optimization"] },
  support: { phase: "Operate", refs: ["CO:13 Optimize personnel time"] },
  baseline: { phase: "Operate", refs: ["CO:02 Cost model", "FinOps: Planning and estimating"] },
  priced: { phase: "Inform", refs: ["CO:02 Cost model", "FinOps: Planning and estimating"] },
  fresh: { phase: "Inform", refs: ["Data should be accessible, timely and accurate"] },
};

/** Services an enterprise landing zone usually needs, and that estimates often leave out. */
export const BASELINE: { id: string; label: string; pattern: RegExp; why: string }[] = [
  { id: "monitoring", label: "Monitoring and logs", pattern: /log analytics|azure monitor|application insights|\bmonitor\b/i, why: "Log Analytics ingestion and retention is often 5–10% of a production estate." },
  { id: "security", label: "Threat protection", pattern: /defender|sentinel|security center/i, why: "Microsoft Defender for Cloud plans are priced per server, database and storage account." },
  { id: "backup", label: "Backup and recovery", pattern: /backup|site recovery/i, why: "Protected instances and backup storage are billed separately from the workload." },
  { id: "network", label: "Network edge and connectivity", pattern: /firewall|vpn gateway|expressroute|application gateway|front door|bastion|load balancer|nat gateway/i, why: "Hub firewalls, gateways and Bastion are fixed hourly costs, whatever the workload size." },
  { id: "secrets", label: "Key and secret management", pattern: /key vault|managed hsm/i, why: "Key Vault operations and HSM-backed keys are small but always present." },
];

export function readiness(doc: EstimateDocument, cost?: SheetCost): Readiness {
  const sheet = cost ?? costSheet(doc);
  const plan = planOf(doc);
  const checks: ReadinessCheck[] = [];
  const empty = doc.items.length === 0;
  const push = (check: Omit<ReadinessCheck, "phase" | "refs">) => checks.push({ ...check, ...(META[check.id] ?? { phase: "Operate", refs: [] }) });

  push({
    id: "owner",
    area: "Accountability",
    title: "Business owner and project are named",
    status: doc.clientName.trim() && doc.projectName.trim() ? "pass" : doc.clientName.trim() || doc.projectName.trim() ? "warn" : "fail",
    finding: doc.clientName.trim() && doc.projectName.trim() ? `${doc.clientName} · ${doc.projectName}` : "The sheet has no client or project set.",
    action: "Fill in Client and Project, so every forecast and invoice line traces back to someone accountable.",
  });

  const centres = showback(doc, "costCenter", false, sheet);
  const centreRatio = centres.allocatedRatio;
  push({
    id: "cost-centre",
    area: "Accountability",
    title: "Spend is allocated to cost centres",
    status: empty ? "warn" : centreRatio != null && centreRatio >= 0.9 ? "pass" : centreRatio != null && centreRatio >= 0.5 ? "warn" : "fail",
    finding: centreRatio == null ? "No priced lines yet." : `${Math.round(centreRatio * 100)}% of spend has a cost centre.`,
    action: "Set a cost centre on each line. Use the same value as your Azure tag policy (for example costCenter) so showback matches the invoice.",
  });

  const untagged = doc.items.filter((line) => !line.costCenter?.trim() || !line.owner?.trim() || !line.environment).length;
  push({
    id: "tags",
    area: "Accountability",
    title: "Lines carry the tags your Azure Policy will require",
    status: empty ? "warn" : untagged === 0 ? "pass" : untagged <= doc.items.length / 4 ? "warn" : "fail",
    finding: untagged === 0 ? "Every line has a cost centre, owner and environment." : `${untagged} of ${doc.items.length} lines are missing a cost centre, owner or environment.`,
    action: "Set the three tags on every line, then assign the built-in Azure Policy \"Require a tag on resources\" (or inherit tags from the resource group) so the deployed estate matches. Budget & forecast exports a starter template.",
  });

  const unclassified = doc.items.filter((line) => !environmentOf(line).environment).length;
  push({
    id: "environment",
    area: "Accountability",
    title: "Every line has an environment",
    status: empty ? "warn" : unclassified === 0 ? "pass" : unclassified <= doc.items.length / 4 ? "warn" : "fail",
    finding: unclassified === 0 ? "All lines are production, non-production or shared." : `${unclassified} of ${doc.items.length} lines have no environment.`,
    action: "Set Environment on each line. It drives scheduling advice, Dev/Test pricing and showback.",
  });

  const fc = forecast(doc, sheet, plan);
  push({
    id: "budget",
    area: "Cost control",
    title: "A monthly budget is set and the forecast fits it",
    status: plan.monthlyBudget <= 0 ? "fail" : fc.firstOverrun ? "warn" : "pass",
    finding:
      plan.monthlyBudget <= 0
        ? "No budget is set."
        : fc.firstOverrun
          ? `The forecast goes over budget in ${fc.firstOverrun.label}.`
          : `The forecast stays within budget for ${plan.horizonMonths} months.`,
    action: "Set a budget in Budget & forecast, then create the same budget with alerts in Azure Cost Management for each subscription.",
  });

  const groups = new Set(doc.items.map((line) => line.group || "Untagged"));
  push({
    id: "waves",
    area: "Cost control",
    title: "Adoption is planned in migration waves",
    status: plan.waves.length > 0 ? "pass" : groups.size > 1 ? "warn" : "pass",
    finding: plan.waves.length > 0 ? `${plan.waves.length} workload ${plan.waves.length === 1 ? "group has" : "groups have"} a start month.` : "Every workload is forecast to start in the first month.",
    action: "Give each workload group a start month and ramp in Budget & forecast, so the forecast follows the migration plan instead of assuming day-one spend.",
  });

  const perUnit = plan.unitsPerMonth > 0 && plan.unitName ? fc.steadyState / plan.unitsPerMonth : null;
  push({
    id: "unit",
    area: "Cost control",
    title: "Cost is tied to a business measure",
    status: perUnit != null ? "pass" : "warn",
    finding: perUnit != null ? `Full run rate works out to ${perUnit < 1 ? perUnit.toFixed(4) : perUnit.toFixed(2)} ${doc.currency} per ${plan.unitName}.` : "No unit of business value is set, so growth in cost cannot be compared with growth in the business.",
    action: "In Budget & forecast, name the unit the workload serves (users, orders, transactions) and how many a month. Cost per unit is how FinOps shows that spend is buying value.",
  });

  const coverage = commitmentCoverage(doc, sheet.lines);
  push({
    id: "commitment",
    area: "Optimization",
    title: "Steady compute is covered by commitments",
    status: coverage.ratio == null ? "pass" : coverage.ratio >= 0.6 ? "pass" : coverage.ratio >= 0.3 ? "warn" : "fail",
    finding: coverage.ratio == null ? "No compute runs all month on this sheet." : `${Math.round(coverage.ratio * 100)}% of always-on compute is on a reservation or savings plan.`,
    action: "Commit the base load with a 3-year savings plan or reservations. Most enterprises target 60–80% coverage. See Optimize.",
  });

  const nonprodAlwaysOn = doc.items.filter((line) => environmentOf(line).environment === "nonproduction" && isHourly(line) && line.hoursPerMonth > SCHEDULED_HOURS + 40 && line.model === "payg");
  push({
    id: "schedule",
    area: "Optimization",
    title: "Non-production compute is scheduled",
    status: nonprodAlwaysOn.length === 0 ? "pass" : "warn",
    finding: nonprodAlwaysOn.length === 0 ? "No non-production compute runs around the clock." : `${nonprodAlwaysOn.length} non-production ${nonprodAlwaysOn.length === 1 ? "line runs" : "lines run"} around the clock.`,
    action: "Add auto-shutdown outside business hours. See Optimize for the saving.",
  });

  const prodLines = doc.items.some((line) => environmentOf(line).environment === "production");
  const weakSupport = doc.supportPlan === "basic" || doc.supportPlan === "developer";
  push({
    id: "support",
    area: "Platform baseline",
    title: "Support plan matches production use",
    status: prodLines && weakSupport ? "warn" : "pass",
    finding: prodLines && weakSupport ? "Production workloads are on a Basic or Developer support plan." : "The support plan suits the workloads on this sheet.",
    action: "Production workloads usually need Standard, Professional Direct or a Unified agreement for business-critical response times.",
  });

  const services = doc.items.map((line) => `${line.serviceName} ${line.role} ${line.spec}`).join(" \n ");
  const missing = BASELINE.filter((item) => !item.pattern.test(services));
  push({
    id: "baseline",
    area: "Platform baseline",
    title: "Landing zone services are costed",
    status: empty ? "warn" : missing.length === 0 ? "pass" : missing.length <= 2 ? "warn" : "fail",
    finding: missing.length === 0 ? "Monitoring, security, backup, networking and Key Vault are all on the sheet." : `Not on the sheet: ${missing.map((item) => item.label.toLowerCase()).join(", ")}.`,
    action: missing.length ? missing.map((item) => item.why).join(" ") : "Keep them in the estimate as the workloads grow.",
  });

  const unpriced = sheet.unpricedCount;
  push({
    id: "priced",
    area: "Estimate quality",
    title: "Every line has a price",
    status: unpriced === 0 ? "pass" : "fail",
    finding: unpriced === 0 ? "No unpriced lines." : `${unpriced} ${unpriced === 1 ? "line has" : "lines have"} no price and ${unpriced === 1 ? "is" : "are"} left out of totals.`,
    action: "Reprice or replace the lines marked Price unavailable before sharing the estimate.",
  });

  const staleCutoff = Date.now() - 90 * 24 * 3600 * 1000;
  const stale = doc.items.filter((line) => line.pricedAt && Date.parse(line.pricedAt) < staleCutoff).length;
  push({
    id: "fresh",
    area: "Estimate quality",
    title: "Prices are less than 90 days old",
    status: stale === 0 ? "pass" : "warn",
    finding: stale === 0 ? "All prices are recent." : `${stale} ${stale === 1 ? "line was" : "lines were"} priced more than 90 days ago.`,
    action: "Change the currency and back, or re-add the lines, to fetch today's retail prices.",
  });

  const points = checks.reduce((sum, check) => sum + (check.status === "pass" ? 1 : check.status === "warn" ? 0.5 : 0), 0);
  const score = checks.length ? Math.round((points / checks.length) * 100) : 0;
  return {
    checks,
    score,
    passed: checks.filter((check) => check.status === "pass").length,
    maturity: maturityOf(score),
  };
}

/** Crawl below 50%, walk from 50%, run from 85%. */
export function maturityOf(score: number): Maturity {
  return score >= 85 ? "Run" : score >= 50 ? "Walk" : "Crawl";
}
