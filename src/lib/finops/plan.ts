import { ENVIRONMENTS, type BomLine, type Environment, type FinopsPlan, type LineCost, type MigrationWave } from "../pricing/types";

export const HORIZONS = [12, 24, 36, 60] as const;

export function defaultPlan(today = new Date()): FinopsPlan {
  return {
    monthlyBudget: 0,
    alertPct: 80,
    startMonth: monthKey(today.getUTCFullYear(), today.getUTCMonth() + 1),
    horizonMonths: 36,
    growthPctPerYear: 0,
    waves: [],
    unitName: "",
    unitsPerMonth: 0,
  };
}

export function planOf(doc: { finops?: FinopsPlan }): FinopsPlan {
  return sanitizePlan(doc.finops);
}

/** Accepts anything a client sends and returns a plan the calculations can trust. */
export function sanitizePlan(input: unknown): FinopsPlan {
  const base = defaultPlan();
  if (!input || typeof input !== "object") return base;
  const source = input as Partial<FinopsPlan>;
  const waves = Array.isArray(source.waves)
    ? source.waves
        .slice(0, 100)
        .map((wave) => sanitizeWave(wave))
        .filter((wave): wave is MigrationWave => wave != null)
    : [];
  const seen = new Set<string>();
  return {
    monthlyBudget: clamp(source.monthlyBudget, 0, 1e12, 0),
    alertPct: Math.round(clamp(source.alertPct, 1, 200, base.alertPct)),
    startMonth: typeof source.startMonth === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(source.startMonth) ? source.startMonth : base.startMonth,
    horizonMonths: HORIZONS.includes(source.horizonMonths as (typeof HORIZONS)[number]) ? (source.horizonMonths as number) : base.horizonMonths,
    growthPctPerYear: clamp(source.growthPctPerYear, -50, 300, 0),
    waves: waves.filter((wave) => (seen.has(wave.group) ? false : (seen.add(wave.group), true))),
    unitName: typeof source.unitName === "string" ? source.unitName.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40) : "",
    unitsPerMonth: clamp(source.unitsPerMonth, 0, 1e12, 0),
  };
}

function sanitizeWave(input: unknown): MigrationWave | null {
  if (!input || typeof input !== "object") return null;
  const wave = input as Partial<MigrationWave>;
  if (typeof wave.group !== "string") return null;
  return {
    group: wave.group.trim().slice(0, 80),
    startOffset: Math.round(clamp(wave.startOffset, 0, 35, 0)),
    rampMonths: Math.round(clamp(wave.rampMonths, 1, 24, 1)),
  };
}

export function sanitizeEnvironment(value: unknown): Environment | undefined {
  return ENVIRONMENTS.includes(value as Environment) ? (value as Environment) : undefined;
}

const NONPROD = /\b(dev|devtest|development|test|testing|qa|uat|sit|stage|staging|sandbox|sbx|non-?prod|nonproduction|demo|poc|pilot|training|lab)\b/i;
const PROD = /\b(prod|production|prd|live|dr)\b/i;
const SHARED = /\b(shared|platform|hub|landing ?zone|connectivity|management|identity|security|monitoring)\b/i;

/** The environment a line belongs to: the one set on it, or one read from its tag, name and notes. */
export function environmentOf(line: Pick<BomLine, "environment" | "group" | "role" | "notes">): { environment: Environment | null; inferred: boolean } {
  if (line.environment) return { environment: line.environment, inferred: false };
  const text = `${line.group} ${line.role} ${line.notes}`;
  if (NONPROD.test(text)) return { environment: "nonproduction", inferred: true };
  if (PROD.test(text)) return { environment: "production", inferred: true };
  if (SHARED.test(text)) return { environment: "shared", inferred: true };
  return { environment: null, inferred: true };
}

/** Monthly cost with upfront reservations spread over their term: the figure showback and budgets use. */
export function effectiveMonthly(cost: LineCost | undefined): number {
  if (!cost || cost.unpriced) return 0;
  return cost.amortizedMonthly > 0 ? cost.amortizedMonthly : cost.monthly;
}

export function isHourly(line: BomLine): boolean {
  return line.prices?.standard?.unit === "hour";
}

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function addMonths(start: string, offset: number): { key: string; label: string } {
  const [year, month] = start.split("-").map(Number);
  const index = year * 12 + (month - 1) + offset;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  return { key: monthKey(y, m), label };
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}
