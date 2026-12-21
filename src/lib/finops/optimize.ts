import { costLine, lineSupportsModel, wantsHybridBenefit } from "../pricing/engine";
import { withRuntimeHours } from "../pricing/workload";
import { MODEL_SHORT, type BomLine, type EstimateDocument, type LineCost, type PricingModel } from "../pricing/types";
import { effectiveMonthly, environmentOf, isHourly } from "./plan";

export type RecommendationKind = "commitment" | "hybrid-benefit" | "schedule" | "dev-test" | "spot";

/**
 * Microsoft's order for savings: remove waste first, then get the pricing and licensing right,
 * and only then commit, because "discounts reduce rates, not waste". Committing before
 * cleaning up locks the waste in for one or three years.
 */
export type RecommendationPhase = "waste" | "pricing" | "commit";

export const PHASES: { id: RecommendationPhase; title: string; summary: string }[] = [
  { id: "waste", title: "1. Remove waste", summary: "Stop paying for capacity nobody uses. Do this before any commitment." },
  { id: "pricing", title: "2. Use the right price and licence", summary: "Hybrid Benefit, Dev/Test and Spot lower the rate without a long-term commitment." },
  { id: "commit", title: "3. Commit to the clean base load", summary: "Reservations for stable, always-on workloads. Savings plans for workloads that will change size, region or service." },
];

const PHASE_OF: Record<RecommendationKind, RecommendationPhase> = {
  schedule: "waste",
  "hybrid-benefit": "pricing",
  "dev-test": "pricing",
  spot: "pricing",
  commitment: "commit",
};

export function phaseOf(kind: RecommendationKind): RecommendationPhase {
  return PHASE_OF[kind];
}

export type Recommendation = {
  id: string;
  kind: RecommendationKind;
  title: string;
  detail: string;
  /** What has to be true before acting on it. */
  caveat: string;
  lineIds: string[];
  monthlySavings: number;
  effort: "low" | "medium";
  /** Line changes that apply it. Empty when it needs a decision outside this sheet. */
  patches: { lineId: string; patch: Partial<BomLine> }[];
};

/** Hours a line must run each month before a commitment pays off reliably (70% of the month). */
export const STEADY_HOURS = 511;
/** Business hours: 12 hours a day, 5 days a week. */
export const SCHEDULED_HOURS = 260;

const COMMITMENTS: PricingModel[] = ["sp-3", "ri-3", "sp-1", "ri-1", "ri-1m"];
const BURSTY = /\b(batch|render|rendering|worker|workers|build|ci|agent|agents|hpc|queue|job|jobs|etl|crawler|simulation)\b/i;
const MIN_SAVING_RATIO = 0.01;

type Ctx = Pick<EstimateDocument, "eaDiscountPct" | "devTest" | "hybridBenefit" | "currency">;

export function recommendations(doc: EstimateDocument, costs?: LineCost[]): Recommendation[] {
  const lineCosts = costs ?? doc.items.map((line) => costLine(line, doc));
  const out: Recommendation[] = [];
  const devTestCandidates: { line: BomLine; saving: number }[] = [];

  doc.items.forEach((line, index) => {
    const cost = lineCosts[index];
    if (!cost || cost.unpriced) return;
    const current = effectiveMonthly(cost);
    if (current <= 0) return;
    const env = environmentOf(line).environment;
    const hourly = isHourly(line);

    // 1. Non-production compute that runs around the clock: schedule it to business hours.
    if (env === "nonproduction" && hourly && line.hoursPerMonth > SCHEDULED_HOURS + 40 && (line.model === "payg" || line.model === "spot" || line.model === "low")) {
      const scheduled = withRuntimeHours(line, SCHEDULED_HOURS);
      const saving = current - priced(scheduled, doc);
      if (worth(saving, current)) {
        out.push({
          id: `schedule:${line.id}`,
          kind: "schedule",
          title: `Shut down ${name(line)} outside business hours`,
          detail: `Runs ${Math.round(line.hoursPerMonth)} hours a month today. An auto-shutdown schedule of 12 hours a day on weekdays brings it to about ${SCHEDULED_HOURS} hours.`,
          caveat: "Use Azure Automation or DevTest Labs auto-shutdown, and agree the window with the team that uses the environment.",
          lineIds: [line.id],
          monthlySavings: saving,
          effort: "low",
          patches: [{ lineId: line.id, patch: { hoursPerMonth: SCHEDULED_HOURS, components: scheduled.components } }],
        });
      }
    }

    const spotCandidate = line.model === "payg" && hourly && env !== "production" && BURSTY.test(`${line.role} ${line.group} ${line.notes}`) && lineSupportsModel(line, "spot", doc.hybridBenefit);

    // 2. Steady pay-as-you-go compute: commit, following Microsoft's guidance on the instrument.
    if (line.model === "payg" && hourly && line.hoursPerMonth >= STEADY_HOURS && env !== "nonproduction" && !spotCandidate) {
      const options = COMMITMENTS.filter((model) => lineSupportsModel(line, model, doc.hybridBenefit) && credibleRate(line, model))
        .map((model) => ({ model, monthly: priced({ ...line, model, riBilling: "monthly" }, doc) }))
        .filter((option) => option.monthly > 0 && option.monthly < current);
      const choice = chooseCommitment(options, env === "production");
      if (choice && worth(current - choice.pick.monthly, current)) {
        const saving = current - choice.pick.monthly;
        const pct = (amount: number) => Math.round(((current - amount) / current) * 100);
        const reservation = choice.pick.model.startsWith("ri-");
        const other = choice.alternative ? ` A ${MODEL_SHORT[choice.alternative.model]} would save ${pct(choice.alternative.monthly)}%${choice.alternative.model.startsWith("sp-") ? " and can move between sizes, regions and services" : ""}.` : "";
        out.push({
          id: `commit:${line.id}`,
          kind: "commitment",
          title: `Move ${name(line)} to a ${MODEL_SHORT[choice.pick.model]}`,
          detail: `${reservation
            ? `It is production and runs ${Math.round(line.hoursPerMonth)} hours a month, so it counts as stable: Microsoft recommends a reservation, which saves the most when fully used.`
            : `It runs ${Math.round(line.hoursPerMonth)} hours a month but is not marked as stable production, so Microsoft's guidance points to a savings plan, which follows the workload if it changes size or region.`} Saves ${pct(choice.pick.monthly)}%.${other}`,
          caveat: "Right-size first: discounts reduce rates, not waste. Size the commitment to the base load you are sure of, not the peak.",
          lineIds: [line.id],
          monthlySavings: saving,
          effort: "low",
          patches: [{ lineId: line.id, patch: { model: choice.pick.model, riBilling: "monthly" } }],
        });
      }
    }

    // 3. Windows or SQL licence included: Azure Hybrid Benefit.
    if ((line.prices?.ahb || line.components.some(part => part.followParent && part.prices.ahb)) && !wantsHybridBenefit(doc.hybridBenefit, line.hybridBenefit)) {
      const saving = current - priced({ ...line, hybridBenefit: true }, doc);
      if (worth(saving, current)) {
        out.push({
          id: `ahb:${line.id}`,
          kind: "hybrid-benefit",
          title: `Apply Azure Hybrid Benefit to ${name(line)}`,
          detail: `Removes the Windows Server or SQL Server licence from the hourly rate. Saves ${Math.round((saving / current) * 100)}%.`,
          caveat: "Needs licences with active Software Assurance or a subscription. Check the count with your licensing team.",
          lineIds: [line.id],
          monthlySavings: saving,
          effort: "low",
          patches: [{ lineId: line.id, patch: { hybridBenefit: true } }],
        });
      }
    }

    // 4. Interruptible work: Spot.
    if (spotCandidate) {
      const saving = current - priced({ ...line, model: "spot" }, doc);
      if (worth(saving, current)) {
        out.push({
          id: `spot:${line.id}`,
          kind: "spot",
          title: `Run ${name(line)} on Spot capacity`,
          detail: `Looks like interruptible work. Spot saves ${Math.round((saving / current) * 100)}% at today's price.`,
          caveat: "Azure can evict Spot VMs at short notice. Only use it for work that checkpoints or can be retried.",
          lineIds: [line.id],
          monthlySavings: saving,
          effort: "medium",
          patches: [{ lineId: line.id, patch: { model: "spot" } }],
        });
      }
    }

    // 5. Dev/Test pricing, which is sheet-wide, so collect non-production lines.
    if (!doc.devTest && env === "nonproduction" && (line.prices?.devtest || line.components.some(part => part.followParent && part.prices.devtest))) {
      const saving = current - priced(line, { ...doc, devTest: true });
      if (saving > 0) devTestCandidates.push({ line, saving });
    }
  });

  const devTestSaving = devTestCandidates.reduce((sum, item) => sum + item.saving, 0);
  const devTestBase = devTestCandidates.reduce((sum, item) => sum + effectiveMonthly(lineCosts[doc.items.indexOf(item.line)]), 0);
  if (devTestCandidates.length && worth(devTestSaving, devTestBase)) {
    out.push({
      id: "dev-test",
      kind: "dev-test",
      title: `Price ${devTestCandidates.length} non-production ${devTestCandidates.length === 1 ? "line" : "lines"} on a Dev/Test subscription`,
      detail: "Dev/Test subscriptions drop the Windows and SQL licence and offer lower rates on several services. Move these lines to their own sheet with Dev/Test turned on.",
      caveat: "Dev/Test is for Visual Studio subscribers and must not run production workloads. It is set per subscription, so the move is a design decision.",
      lineIds: devTestCandidates.map((item) => item.line.id),
      monthlySavings: devTestSaving,
      effort: "medium",
      patches: [],
    });
  }

  const order = PHASES.map((phase) => phase.id);
  return dedupe(out).sort((a, b) => order.indexOf(phaseOf(a.kind)) - order.indexOf(phaseOf(b.kind)) || b.monthlySavings - a.monthlySavings);
}

/** Compare compatible changes on each line. Independent saving percentages
 * overlap when a licence discount is combined with scheduling or a commitment. */
export function combinedSavings(doc: EstimateDocument, recs: Recommendation[], costs: LineCost[]) {
  const patches = new Map<string, Partial<BomLine>[]>();
  for (const rec of recs) {
    for (const { lineId, patch } of rec.patches) {
      const changes = patches.get(lineId) ?? [];
      changes.push(patch);
      patches.set(lineId, changes);
    }
  }
  let savings = 0;
  const items = doc.items.map((line, index) => {
    const changes = patches.get(line.id);
    if (!changes?.length || costs[index]?.unpriced) return line;
    const current = effectiveMonthly(costs[index]);
    let best = current;
    let selected = line;
    // At most one change of each kind per line. Reprice each combination
    // so applying the displayed option always gives the displayed savings.
    const variants = [line];
    for (const patch of changes) {
      const previous = variants.length;
      for (let i = 0; i < previous; i++) {
        const candidate = { ...variants[i], ...patch };
        const monthly = priced(candidate, doc);
        if (monthly < best) {
          best = monthly;
          selected = candidate;
        }
        variants.push(candidate);
      }
    }
    savings += current - best;
    return selected;
  });
  return { savings, optimized: { ...doc, items } };
}

export function applyRecommendation(doc: EstimateDocument, rec: Recommendation): EstimateDocument {
  if (!rec.patches.length) return doc;
  const byId = new Map(rec.patches.map((item) => [item.lineId, item.patch]));
  return { ...doc, items: doc.items.map((line) => (byId.has(line.id) ? { ...line, ...byId.get(line.id) } : line)) };
}

/** Steady compute spend covered by a reservation or savings plan, as a share of all steady compute. */
export function commitmentCoverage(doc: EstimateDocument, costs?: LineCost[]): { covered: number; eligible: number; ratio: number | null } {
  const lineCosts = costs ?? doc.items.map((line) => costLine(line, doc));
  let covered = 0;
  let eligible = 0;
  doc.items.forEach((line, index) => {
    if (!isHourly(line) || line.hoursPerMonth < STEADY_HOURS) return;
    if (environmentOf(line).environment === "nonproduction") return;
    if (line.model === "spot" || line.model === "low") return;
    const amount = effectiveMonthly(lineCosts[index]);
    if (amount <= 0) return;
    eligible += amount;
    if (line.model !== "payg") covered += amount;
  });
  return { covered, eligible, ratio: eligible > 0 ? covered / eligible : null };
}

type CommitOption = { model: PricingModel; monthly: number };

/**
 * Microsoft: choose a reservation for workloads that run continuously and are highly stable,
 * and a savings plan for dynamic or evolving ones. Stable production takes the cheapest option
 * (a fully used reservation usually is); anything else takes the cheapest savings plan, falling
 * back to a reservation only when no savings plan rate exists. The other family is offered as
 * the alternative.
 */
export function chooseCommitment(options: CommitOption[], stable: boolean): { pick: CommitOption; alternative: CommitOption | null } | null {
  if (!options.length) return null;
  const cheapest = (list: CommitOption[]) => list.reduce<CommitOption | null>((best, option) => (!best || option.monthly < best.monthly ? option : best), null);
  const plans = options.filter((option) => option.model.startsWith("sp-"));
  const reservations = options.filter((option) => option.model.startsWith("ri-"));
  const pick = stable ? cheapest(options) : cheapest(plans) ?? cheapest(reservations);
  if (!pick) return null;
  const alternative = pick.model.startsWith("ri-") ? cheapest(plans) : cheapest(reservations);
  return { pick, alternative };
}

/**
 * Azure always prices a 3-year commitment below the 1-year one. When a price book has the same
 * rate for both, it came from a mismatched meter, so advice built on it would mislead.
 */
export function credibleRate(line: BomLine, model: PricingModel): boolean {
  const book = line.prices?.standard;
  if (!book) return false;
  if ((model === "sp-1" || model === "sp-3") && book.sp1 != null && book.sp3 != null && book.sp1 <= book.sp3) return false;
  if ((model === "ri-1" || model === "ri-3") && book.ri1 != null && book.ri3 != null && book.ri3 / 36 >= book.ri1 / 12) return false;
  return true;
}

function priced(line: BomLine, ctx: Ctx): number {
  const cost = costLine(line, ctx);
  return cost.unpriced ? Number.POSITIVE_INFINITY : effectiveMonthly(cost);
}

function worth(saving: number, base: number): boolean {
  return Number.isFinite(saving) && saving > 0 && base > 0 && saving / base >= MIN_SAVING_RATIO;
}

function name(line: BomLine): string {
  return line.role || line.serviceName || "this line";
}

function dedupe(recs: Recommendation[]): Recommendation[] {
  const seen = new Set<string>();
  return recs.filter((rec) => (seen.has(rec.id) ? false : (seen.add(rec.id), true)));
}
