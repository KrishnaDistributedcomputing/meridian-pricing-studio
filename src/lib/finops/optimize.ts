import { costLine, lineSupportsModel, wantsHybridBenefit } from "../pricing/engine";
import { MODEL_SHORT, type BomLine, type EstimateDocument, type LineCost, type PricingModel } from "../pricing/types";
import { effectiveMonthly, environmentOf, isHourly } from "./plan";

export type RecommendationKind = "commitment" | "hybrid-benefit" | "schedule" | "dev-test" | "spot";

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

const COMMITMENTS: PricingModel[] = ["sp-3", "ri-3", "sp-1", "ri-1"];
const BURSTY = /\b(batch|render|rendering|worker|workers|build|ci|agent|agents|hpc|queue|job|jobs|etl|crawler|simulation)\b/i;
const MIN_SAVING_RATIO = 0.01;

type Ctx = Pick<EstimateDocument, "eaDiscountPct" | "devTest" | "hybridBenefit">;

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
      const saving = current - priced({ ...line, hoursPerMonth: SCHEDULED_HOURS }, doc);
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
          patches: [{ lineId: line.id, patch: { hoursPerMonth: SCHEDULED_HOURS } }],
        });
      }
    }

    const spotCandidate = line.model === "payg" && hourly && env !== "production" && BURSTY.test(`${line.role} ${line.group} ${line.notes}`) && lineSupportsModel(line, "spot");

    // 2. Steady pay-as-you-go compute: commit to a savings plan or reservation.
    if (line.model === "payg" && hourly && line.hoursPerMonth >= STEADY_HOURS && env !== "nonproduction" && !spotCandidate) {
      let best: { model: PricingModel; monthly: number } | null = null;
      let plan3: number | null = null;
      for (const model of COMMITMENTS) {
        if (!lineSupportsModel(line, model) || !credibleRate(line, model)) continue;
        const monthly = priced({ ...line, model, riBilling: "monthly" }, doc);
        if (!(monthly > 0)) continue;
        if (model === "sp-3") plan3 = monthly;
        if (!best || monthly < best.monthly) best = { model, monthly };
      }
      if (best && worth(current - best.monthly, current)) {
        const saving = current - best.monthly;
        const flexibleNote =
          best.model.startsWith("ri-") && plan3 != null && plan3 < current
            ? ` A 3-year savings plan saves ${Math.round(((current - plan3) / current) * 100)}% instead and can move between sizes and regions.`
            : "";
        out.push({
          id: `commit:${line.id}`,
          kind: "commitment",
          title: `Move ${name(line)} to a ${MODEL_SHORT[best.model]}`,
          detail: `It runs ${Math.round(line.hoursPerMonth)} hours a month on pay as you go, which is steady enough to commit. Saves ${Math.round((saving / current) * 100)}%.${flexibleNote}`,
          caveat: best.model.startsWith("ri-")
            ? "A reservation is locked to the size family and region. Buy it once the workload is stable in production."
            : "A savings plan is an hourly spend commitment. Size it to the base load, not the peak.",
          lineIds: [line.id],
          monthlySavings: saving,
          effort: "low",
          patches: [{ lineId: line.id, patch: { model: best.model, riBilling: "monthly" } }],
        });
      }
    }

    // 3. Windows or SQL licence included: Azure Hybrid Benefit.
    if (line.prices?.ahb && !wantsHybridBenefit(doc.hybridBenefit, line.hybridBenefit)) {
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
    if (!doc.devTest && env === "nonproduction" && line.prices?.devtest) {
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

  return dedupe(out).sort((a, b) => b.monthlySavings - a.monthlySavings);
}

/**
 * Each saving is measured on its own against today's sheet. Hybrid Benefit stacks with a
 * schedule or a commitment, so applying several can save a little less than the sum.
 */
export function totalSavings(recs: Recommendation[]): number {
  return recs.reduce((sum, rec) => sum + rec.monthlySavings, 0);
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
  return effectiveMonthly(costLine(line, ctx));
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
