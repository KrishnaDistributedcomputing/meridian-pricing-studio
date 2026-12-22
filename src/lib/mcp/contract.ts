import { createHash } from "node:crypto";
import catalog from "./tools.json";

export type Data = Record<string, any>;
export type Ref = { kind: string; id: string; version: number };
export type Actor = { org: string; user: string; name: string; currency: string; client: string; grants: string[] };
export class InputError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
export const deny = () => new InputError("That record is unavailable or has changed. Reload the source and try again.", 404);
export const isObject = (v: unknown): v is Data => !!v && typeof v === "object" && !Array.isArray(v);
export const idOK = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(v);
export const same = (a: Ref, b: Ref) => !!a && !!b && a.id === b.id && a.kind === b.kind && a.version === b.version;
export const scope: Record<string,string> = {
  workspace_context:"workspace.read", customer_resolve:"customers.read", costs_list:"estimates.read",
  architecture_search:"catalog.read", architecture_get:"catalog.read", rates_lookup:"pricing.read",
  estimate_calculate:"pricing.calculate", workbook_preview:"estimates.preview", estimate_compare:"estimates.read",
  design_compose:"designs.draft", plan_compose:"plans.draft", readiness_check:"plans.review",
  artifact_get:"artifacts.read", review_prepare:"reviews.request", review_status:"reviews.read",
  revision_commit:"revisions.commit", job_status:"jobs.read", job_cancel:"jobs.cancel",
};
export const allScopes = [...new Set(Object.values(scope))];
export const tools: Data[] = catalog.tools;
export const visible = (p: Actor) => tools.filter(t => p.grants.includes(scope[t.name]));

export function canonical(data: unknown): string {
  return JSON.stringify(data, (_, v) => isObject(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);
}
export const digest = (x: unknown) => createHash("sha256").update(canonical(x)).digest("hex");

// This interpreter accepts only the fixed, checked-in schema vocabulary. No client-supplied schemas or patterns.
export function matches(s: Data, x: any): boolean {
  if (s.type) {
    const kind = x === null ? "null" : Array.isArray(x) ? "array" : typeof x;
    const types = Array.isArray(s.type) ? s.type : [s.type];
    if (!types.includes(kind) && !(types.includes("integer") && Number.isSafeInteger(x))) return false;
  }
  if (s.enum && !s.enum.includes(x) || Object.hasOwn(s,"const") && x !== s.const) return false;
  if (typeof x === "string") {
    if (x.length < s.minLength || x.length > s.maxLength || x.includes("\0")) return false;
    if (s.pattern && !new RegExp(s.pattern,"u").test(x)) return false;
    if (s.format === "date-time" && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(x) || !Number.isFinite(Date.parse(x)))) return false;
  }
  if (typeof x === "number" && (!Number.isFinite(x) || x < s.minimum || x > s.maximum ||
      (s.multipleOf && Math.abs(x/s.multipleOf-Math.round(x/s.multipleOf))>1e-9))) return false;
  if (Array.isArray(x)) {
    if (x.length < s.minItems || x.length > s.maxItems) return false;
    if (s.items && !x.every(v => matches(s.items,v))) return false;
    if (s.uniqueItems && new Set(x.map(canonical)).size !== x.length) return false;
  }
  if (isObject(x)) {
    if (s.required?.some((key:string) => !Object.hasOwn(x,key))) return false;
    for (const k of Object.keys(x)) {
      if (["__proto__","prototype","constructor"].includes(k)) return false;
      if (!Object.hasOwn(s.properties ?? {},k)) { if (s.additionalProperties === false) return false; }
      else if (!matches(s.properties[k],x[k])) return false;
    }
  }
  if (s.not && matches(s.not,x)) return false;
  if (s.anyOf && !s.anyOf.some((v:Data) => matches(v,x))) return false;
  return !s.oneOf || s.oneOf.filter((v:Data) => matches(v,x)).length === 1;
}

export function authorize(p:Actor, name:string, args:Data) {
  const tool = tools.find(t=>t.name === name);
  if (!tool || !p.grants.includes(scope[name])) throw new InputError("Tool unavailable for this identity.",403);
  if (!matches(tool.inputSchema,args)) throw new InputError("Check required fields, quantities, steps and region codes for " + name + ".");
  if (args.workspaceId && args.workspaceId !== p.org) throw deny();
}

export function checked(name:string, value:Data) {
  const result = JSON.parse(JSON.stringify(value));
  const tool = tools.find(t=>t.name === name);
  if (!tool || !matches(tool.outputSchema,result)) throw new InputError("The " + name + " response did not meet its contract. No new result is available.",502);
  return result;
}
