import { regionZones } from "./azure/regions";
import { HOURS_PER_MONTH } from "./pricing/types";

/** Pure rules for capacity requests: validation, the approval workflow, pricing and the register. */

export const CAPACITY_STATUSES = ["draft", "submitted", "approved", "rejected", "fulfilled", "cancelled"] as const;
export type CapacityStatus = (typeof CAPACITY_STATUSES)[number];

export const CAPACITY_STATUS_LABEL: Record<CapacityStatus, string> = {
  draft: "Draft",
  submitted: "Awaiting approval",
  approved: "Approved",
  rejected: "Rejected",
  fulfilled: "Fulfilled",
  cancelled: "Cancelled",
};

export const COMMITMENTS = ["payg", "capacity-reservation", "ri-1", "ri-3", "sp-1", "sp-3"] as const;
export type CapacityCommitment = (typeof COMMITMENTS)[number];

export const COMMITMENT_LABEL: Record<CapacityCommitment, string> = {
  payg: "Pay as you go",
  "capacity-reservation": "On-demand capacity reservation",
  "ri-1": "Capacity reservation + 1-year reserved instance",
  "ri-3": "Capacity reservation + 3-year reserved instance",
  "sp-1": "1-year savings plan",
  "sp-3": "3-year savings plan",
};

export const ENVIRONMENTS = ["production", "nonproduction", "dr"] as const;
export type CapacityEnvironment = (typeof ENVIRONMENTS)[number];
export const ENVIRONMENT_LABEL: Record<CapacityEnvironment, string> = { production: "Production", nonproduction: "Non-production", dr: "Disaster recovery" };

export type CapacityAction = "submit" | "approve" | "reject" | "fulfil" | "cancel" | "reopen";

export const ACTION_LABEL: Record<CapacityAction, string> = {
  submit: "Submit for approval",
  approve: "Approve",
  reject: "Reject",
  fulfil: "Mark fulfilled",
  cancel: "Cancel request",
  reopen: "Reopen as draft",
};

/** Hourly and term rates for one SKU in one region (Linux), from the Retail Prices API. */
export type CapacityRates = { payg?: number; sp1?: number; sp3?: number; ri1?: number; ri3?: number };

export type CapacityInput = {
  title: string;
  sku: string;
  region: string;
  quantity: number;
  environment: CapacityEnvironment;
  workload: string;
  supportTicket: string;
  /** Regional: anywhere in the region. Zonal: pinned to one availability zone. */
  placement: "regional" | "zonal";
  /** Logical zone 1-3 when zonal. */
  zone: number | null;
  justification: string;
  neededBy: string | null;
  termMonths: number;
  commitment: CapacityCommitment;
};

const SKU = /^Standard_[A-Za-z0-9_-]{2,60}$/;
const REGION = /^[a-z0-9]{3,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function line(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function block(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim().slice(0, max) : "";
}

export function sanitizeCapacityInput(
  input: unknown,
  zonesFor: (region: string) => number[] = (region) => regionZones(region).zones,
): { ok: true; value: CapacityInput } | { ok: false; error: string } {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const title = line(raw.title, 120);
  if (title.length < 3) return { ok: false, error: "Give the request a title of at least 3 characters." };
  let sku = line(raw.sku, 70).replace(/\s+/g, "_");
  if (sku && !/^standard_/i.test(sku)) sku = `Standard_${sku}`;
  sku = sku.replace(/^standard_/i, "Standard_");
  if (!SKU.test(sku)) return { ok: false, error: "Choose a VM size such as Standard_D4s_v5." };
  const region = line(raw.region, 40).toLowerCase().replace(/\s+/g, "");
  if (!REGION.test(region)) return { ok: false, error: "Choose an Azure region." };
  const quantity = Math.floor(Number(raw.quantity));
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 10000) return { ok: false, error: "Quantity must be between 1 and 10,000 VMs." };
  const termMonths = Math.floor(Number(raw.termMonths ?? 12));
  if (!Number.isFinite(termMonths) || termMonths < 1 || termMonths > 60) return { ok: false, error: "The term must be between 1 and 60 months." };
  const neededBy = typeof raw.neededBy === "string" && DATE.test(raw.neededBy) ? raw.neededBy : null;
  const environment = (ENVIRONMENTS as readonly string[]).includes(String(raw.environment)) ? (raw.environment as CapacityEnvironment) : "production";
  const commitment = (COMMITMENTS as readonly string[]).includes(String(raw.commitment)) ? (raw.commitment as CapacityCommitment) : "payg";
  const zonesHere = zonesFor(region);
  const zonalRegion = zonesHere.length > 0;
  const placement = raw.placement === "zonal" && zonalRegion ? "zonal" : "regional";
  const zone = placement === "zonal" ? Math.floor(Number(raw.zone)) : null;
  if (placement === "zonal" && (zone == null || !zonesHere.includes(zone))) return { ok: false, error: `Choose availability zone ${zonesHere.join(", ")}.` };
  return {
    ok: true,
    value: { title, sku, region, quantity, environment, workload: line(raw.workload, 80), supportTicket: line(raw.supportTicket, 60), placement, zone, justification: block(raw.justification, 2000), neededBy, termMonths, commitment },
  };
}

/**
 * Azure grants vCPU quota per region and VM family. The family is the size name without its
 * size number: Standard_NC24ads_A100_v4 counts against the NCads_A100_v4 family.
 */
export function quotaFamily(sku: string): string {
  const name = sku.replace(/^Standard_/i, "");
  const match = name.match(/^([A-Za-z]+)\d+(?:-\d+)?(.*)$/);
  return match ? `${match[1]}${match[2]}` : name;
}

type Actor = { isRequester: boolean; canApprove: boolean };

const FLOW: Record<CapacityAction, { from: CapacityStatus[]; to: CapacityStatus; who: (actor: Actor) => boolean }> = {
  submit: { from: ["draft"], to: "submitted", who: (a) => a.isRequester || a.canApprove },
  approve: { from: ["submitted"], to: "approved", who: (a) => a.canApprove },
  reject: { from: ["submitted", "approved"], to: "rejected", who: (a) => a.canApprove },
  fulfil: { from: ["approved"], to: "fulfilled", who: (a) => a.canApprove },
  cancel: { from: ["draft", "submitted", "approved"], to: "cancelled", who: (a) => a.isRequester || a.canApprove },
  reopen: { from: ["rejected", "cancelled"], to: "draft", who: (a) => a.isRequester || a.canApprove },
};

const DONE: Record<CapacityAction, string> = { submit: "submitted", approve: "approved", reject: "rejected", fulfil: "fulfilled", cancel: "cancelled", reopen: "reopened" };

export function isCapacityAction(value: unknown): value is CapacityAction {
  return typeof value === "string" && value in FLOW;
}

/** The status an action leads to, or why it is not allowed. */
export function nextStatus(status: CapacityStatus, action: CapacityAction, actor: Actor, note = ""): { ok: true; status: CapacityStatus } | { ok: false; error: string } {
  const step = FLOW[action];
  if (!step.from.includes(status)) return { ok: false, error: `A request that is ${CAPACITY_STATUS_LABEL[status].toLowerCase()} cannot be ${DONE[action]}.` };
  if (!step.who(actor)) return { ok: false, error: action === "submit" || action === "cancel" || action === "reopen" ? "Only the requester or a capacity approver can do that." : "Only a capacity approver can do that." };
  if (action === "reject" && note.trim().length < 3) return { ok: false, error: "Say why the request is rejected, so the requester can revise it." };
  return { ok: true, status: step.to };
}

/** Actions open to this actor on a request in this status, in the order the UI shows them. */
export function availableActions(status: CapacityStatus, actor: Actor): CapacityAction[] {
  return (Object.keys(FLOW) as CapacityAction[]).filter((action) => nextStatus(status, action, actor, "ok ok").ok);
}

export type PriceOption = {
  commitment: CapacityCommitment;
  label: string;
  /** Monthly cost of the whole ask, or null when the price list has no rate for it. */
  monthly: number | null;
  /** Cost over the requested term. */
  termTotal: number | null;
  savingsPct: number | null;
  note: string;
};

/**
 * What the ask costs under each way of buying it. An on-demand capacity reservation guarantees
 * the VMs in that region and zone and is billed at the pay-as-you-go rate whether they run or
 * not; a reserved instance on the same size and region discounts it, a savings plan does too.
 */
export function priceOptions(rates: CapacityRates, quantity: number, termMonths: number): PriceOption[] {
  const qty = Math.max(0, quantity);
  const payg = rates.payg != null ? rates.payg * HOURS_PER_MONTH * qty : null;
  const hourly = (rate?: number) => (rate != null ? rate * HOURS_PER_MONTH * qty : null);
  const term = (commitment: number | undefined, months: number) => (commitment != null ? (commitment * qty) / months : null);
  const rows: Omit<PriceOption, "termTotal" | "savingsPct" | "label">[] = [
    { commitment: "payg", monthly: payg, note: "Pay only while VMs run. Large or GPU asks can fail to allocate." },
    { commitment: "capacity-reservation", monthly: payg, note: "Reserves the size in a region or zone, billed at the pay-as-you-go rate whether the VMs run or not. Creation can fail if Azure has no capacity. No term; release it any time." },
    { commitment: "ri-1", monthly: term(rates.ri1, 12), note: "A 1-year reservation on the same size and region discounts the capacity reservation. Commit to the base you will use." },
    { commitment: "ri-3", monthly: term(rates.ri3, 36), note: "The deepest discount for capacity you will hold for three years." },
    { commitment: "sp-1", monthly: hourly(rates.sp1), note: "An hourly spend commitment that moves across sizes and regions. Pair it with a capacity reservation to hold the VMs." },
    { commitment: "sp-3", monthly: hourly(rates.sp3), note: "A 3-year spend commitment; flexible across compute; it does not reserve VMs." },
  ];
  return rows.map((row) => ({
    ...row,
    label: COMMITMENT_LABEL[row.commitment],
    monthly: row.monthly == null ? null : round(row.monthly),
    termTotal: row.monthly == null ? null : round(row.monthly * termMonths),
    savingsPct: row.monthly != null && payg ? (payg - row.monthly) / payg : null,
  }));
}

export function monthlyFor(rates: CapacityRates | null, quantity: number, commitment: CapacityCommitment): number | null {
  if (!rates) return null;
  return priceOptions(rates, quantity, 12).find((option) => option.commitment === commitment)?.monthly ?? null;
}

export type RegisterRequest = {
  id: string;
  sku: string;
  region: string;
  family: string;
  quantity: number;
  vcpusPerUnit: number;
  status: CapacityStatus;
  monthlyEstimate: number | null;
};

export type RegisterRow = {
  region: string;
  family: string;
  skus: string[];
  /** vCPUs in approved and fulfilled requests. */
  committedVcpus: number;
  /** vCPUs still awaiting a decision. */
  pendingVcpus: number;
  limit: number | null;
  headroom: number | null;
  overQuota: boolean;
  monthly: number;
  requests: number;
};

/** The central register: committed and pending vCPUs per region and family against quota. */
export function capacityRegister(requests: RegisterRequest[], quotas: { region: string; family: string; vcpuLimit: number }[]): RegisterRow[] {
  const rows = new Map<string, RegisterRow>();
  const key = (region: string, family: string) => `${region}|${family.toLowerCase()}`;
  const row = (region: string, family: string) => {
    const id = key(region, family);
    const existing = rows.get(id);
    if (existing) return existing;
    const created: RegisterRow = { region, family, skus: [], committedVcpus: 0, pendingVcpus: 0, limit: null, headroom: null, overQuota: false, monthly: 0, requests: 0 };
    rows.set(id, created);
    return created;
  };
  for (const request of requests) {
    const committed = request.status === "approved" || request.status === "fulfilled";
    if (!committed && request.status !== "submitted") continue;
    const target = row(request.region, request.family);
    const vcpus = request.quantity * request.vcpusPerUnit;
    if (committed) {
      target.committedVcpus += vcpus;
      target.monthly += request.monthlyEstimate ?? 0;
    } else {
      target.pendingVcpus += vcpus;
    }
    target.requests += 1;
    if (!target.skus.includes(request.sku)) target.skus.push(request.sku);
  }
  for (const quota of quotas) {
    const target = row(quota.region, quota.family);
    target.limit = quota.vcpuLimit;
  }
  for (const target of rows.values()) {
    target.monthly = round(target.monthly);
    if (target.limit != null) {
      target.headroom = target.limit - target.committedVcpus;
      target.overQuota = target.committedVcpus + target.pendingVcpus > target.limit;
    }
  }
  return [...rows.values()].sort((a, b) => a.region.localeCompare(b.region) || a.family.localeCompare(b.family));
}

/** A warning for the approver when approving would take the family past its quota. */
export function quotaWarning(row: RegisterRow | undefined, extraVcpus: number): string {
  if (!row || row.limit == null) return "No vCPU quota is recorded for this region and family. Check the subscription's quota before fulfilling.";
  const after = row.committedVcpus + extraVcpus;
  if (after > row.limit) return `Approving takes ${row.family} in ${row.region} to ${after} vCPUs, past the ${row.limit} vCPU quota. Raise a quota increase before fulfilling.`;
  return "";
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
