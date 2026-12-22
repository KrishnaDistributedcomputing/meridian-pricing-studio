/** Portal client. Pricing, authorization and review state are always server-owned. */
export type Ref = { kind: string; id: string; version: number };
export type Context = { workspaceId: string; customerId: string };
export type Workspace = { temporary?: boolean; workspaceId: string; name: string; defaultCurrency: string; defaultRegion: string | null };
export type Customer = { customerId: string; displayName: string; currency: string; region: string | null };
export type Architecture = { architectureId: string; title: string; purpose: string; catalogVersion: string };
export type Model = {
  architectureId: string; primaryRegion: string; secondaryRegion: string | null; catalogVersion: string;
  fields: { key: string; label: string; default: number; minimum: number; maximum: number; step: number }[];
  assumptions: string[]; exclusions: string[];
};
export type Baseline = { title: string; ref: Ref; currency: string | null; visibility: string };
export type Baselines = { uploads: Baseline[]; sheets: Baseline[]; nextCursor: string | null };
type Amounts = { monthly: string | null; annual: string | null; upfront: string | null };
type Estimate = {
  estimateRef: Ref; recordId: string; currency: string; region: string; coverage: string;
  totals: Amounts; pricedSubtotal: string | null; assumptions: string[]; exclusions: string[]; warnings: string[];
  lines: {
    lineId: string; componentId: string | null; service: string; sku: string; meter: string; region: string;
    monthly: string | null; upfront: string | null; status: string; quantity: string; unit: string; unitPrice: string | null;
    formula: string; source: { source: string; asOf: string; sourceId: string };
  }[];
};
type Comparison = {
  before: { currency: string; totals: Amounts }; after: { currency: string; totals: Amounts };
  comparisonRef: Ref; comparable: boolean; change: Amounts | null; issues: string[];
  lines: { beforeLineId: string | null; afterLineId: string | null; match: string; change: Amounts | null }[];
};
type Design = {
  designRef: Ref; components: { componentId: string; name: string; boundary: string; required: boolean }[];
  flows: { step: number; from: string; to: string; purpose: string; protocol: string }[];
  costMapping: { componentId: string; lineIds: string[]; coverage: string }[]; openQuestions: string[];
};
type Plan = {
  planRef: Ref; blockers: string[];
  steps: { stepId: string; phase: string; task: string; ownerRole: string; dependsOn: string[];
    prerequisites: string[]; acceptance: string; rollback: string; approvalRequired: boolean; componentIds: string[]; lineIds: string[] }[];
};
type Readiness = {
  readinessRef: Ref; status: string;
  checks: { checkId: string; status: string; finding: string; remediation: string | null }[];
};
export type Draft = {
  estimate: Estimate; comparison?: Comparison; design?: Design; plan?: Plan; readiness?: Readiness;
  narrative?: string; runbook?: string; artifactRefs: Ref[];
};
export type Artifact = { ref: Ref; title: string; summary: string; sections: Record<string, string> };
export type Review = {
  status: string; recordId: string; customerId: string; expectedVersion: number; expiresAt: string;
  customerName?: string; artifacts: Artifact[]; canCommit: boolean; client: string;
};
export type Run = {
  createdAt: string; name: string; client: string; status: string; durationMs: number; runId: string;
  customerId?: string; reviewId?: string; recordId?: string; version?: number;
};

export function message(cause: unknown) {
  return cause instanceof Error ? cause.message : "Could not complete this request.";
}

export async function call<T>(name: string, args: object, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  const response = await fetch("/api/assistant", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, arguments: args }), cache: "no-store", signal,
  });
  const data = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (!response.ok || !data?.result) throw new Error(data?.error || "Could not complete this request. Check your session and try again.");
  return data.result;
}

type Request = {
  temporary?: boolean;
  context: Context; model: Model; region: string; secondaryRegion?: string; currency: string;
  quantities: Record<string, number>; additionalControls?: Record<string, number>;
  providerQuotes?: { circuit: number; provider: string; peeringLocation: string; sourceId: string;
    monthly: string; upfront: string; currency: string; quotedAt: string; expiresAt?: string }[];
  baseline?: Baseline; environment: string; requirements: string; task: string;
  rtoMinutes?: number; rpoMinutes?: number; changeWindow?: { start: string; end: string };
};

async function readSection(context: Context, ref: Ref, section: string, signal: AbortSignal) {
  let content = "";
  let cursor: string | null = null;
  do {
    const page: { content: string; nextCursor: string | null } = await call("artifact_get", {
      ...context, artifactRef: ref, section, ...(cursor && { cursor }), maxCharacters: 50000,
    }, signal);
    content += page.content;
    cursor = page.nextCursor;
    if (cursor && content.length >= 500000) throw new Error("The document exceeds the portal preview limit.");
  } while (cursor);
  return content;
}

export async function generate(input: Request, signal: AbortSignal, progress: (stage: string) => void): Promise<Draft> {
  const { context, model, region, secondaryRegion, currency, quantities, additionalControls, baseline } = input;
  if (secondaryRegion && region === secondaryRegion) throw new Error("Choose a different recovery region.");
  if (baseline?.visibility === "hidden") throw new Error("This baseline cannot be compared.");
  const { architectureId, catalogVersion } = model;
  progress("Checking Azure prices");
  const payload = {
    ...context, engine: "architecture", architectureId, catalogVersion, currency, region,
    secondaryRegion: model.secondaryRegion ? secondaryRegion : undefined,
    quantities, additionalControls, providerQuotes: input.providerQuotes,
  };
  if (input.temporary) return call<Draft>("preview_package", {
    estimate:payload, task:input.task, secondaryRegion, requirements:input.requirements.trim() ? [input.requirements.trim()] : [],
    rtoMinutes:input.rtoMinutes, rpoMinutes:input.rpoMinutes, environment:input.environment,
    changeWindow:input.changeWindow, beforeRef:baseline?.ref,
  },signal);
  const estimate = await call<Estimate>("estimate_calculate",payload,signal);
  const estimateRef = estimate.estimateRef;
  const draft: Draft = { estimate, artifactRefs: [estimateRef] };
  if (baseline) {
    progress("Comparing with your saved baseline");
    draft.comparison = await call<Comparison>("estimate_compare", { ...context, beforeRef: baseline.ref, afterRef: estimateRef }, signal);
    draft.artifactRefs.push(draft.comparison.comparisonRef);
  }
  if (input.task === "estimate") return draft;
  progress("Writing the design and tracing connections");
  draft.design = await call<Design>("design_compose", {
    ...context, estimateRef, architectureId, secondaryRegion,
    requirements: input.requirements.trim() ? [input.requirements.trim()] : [],
    rtoMinutes: input.rtoMinutes, rpoMinutes: input.rpoMinutes,
  }, signal);
  const designRef = draft.design.designRef;
  draft.narrative = await readSection(context, designRef, "narrative", signal);
  draft.artifactRefs.push(designRef);
  if (input.task === "design") return draft;
  progress("Preparing the deployment plan");
  draft.plan = await call<Plan>("plan_compose", {
    ...context, estimateRef, designRef, environment: input.environment, changeWindow: input.changeWindow,
  }, signal);
  const planRef = draft.plan.planRef;
  draft.runbook = await readSection(context, planRef, "runbook", signal);
  progress("Checking evidence and open decisions");
  draft.readiness = await call<Readiness>("readiness_check", { ...context, estimateRef, designRef, planRef }, signal);
  draft.artifactRefs.push(planRef, draft.readiness.readinessRef);
  return draft;
}

/** Recover a saved planning package only from its server-returned structured summaries.
 * Raw source-only packages remain readable using the evidence sections. */
export function readPackage(artifacts: Artifact[]): Draft | undefined {
  const summary = (kind: string) => {
    const content = artifacts.find(a => a.ref.kind === kind)?.sections.summary;
    if (!content) return;
    try { return JSON.parse(content); }
    catch { return; }
  };
  const estimate = summary("estimate");
  if (estimate?.basis !== "planning" || estimate.status !== "ready") return;
  const design = summary("design");
  const plan = summary("plan");
  const same = (a: Ref, b: Ref) => a && b && a.kind === b.kind && a.id === b.id && a.version === b.version;
  if (design && !same(design.estimateRef, estimate.estimateRef)) return;
  if (plan && (!design || !same(plan.designRef, design.designRef) || !same(plan.estimateRef, estimate.estimateRef))) return;
  return {
    estimate, design, plan, comparison: summary("comparison"), readiness: summary("readiness"),
    narrative: artifacts.find(a => a.ref.kind === "design")?.sections.narrative,
    runbook: artifacts.find(a => a.ref.kind === "plan")?.sections.runbook,
    artifactRefs: artifacts.map(a => a.ref),
  };
}
