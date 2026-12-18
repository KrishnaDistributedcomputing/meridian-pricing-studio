import "server-only";

import { randomBytes } from "node:crypto";
import { queryPrices, selectCurrent, type RetailItem } from "./azure/client";
import { escapeOData } from "./azure/url";
import { sql } from "./db";
import { getReference } from "./reference";
import { zonesIn } from "./reference-core";
import { orgId } from "./tenant";
import { getVmSpec } from "./vm/specs";
import {
  capacityRegister,
  monthlyFor,
  nextStatus,
  quotaFamily,
  quotaWarning,
  sanitizeCapacityInput,
  type CapacityAction,
  type CapacityCommitment,
  type CapacityEnvironment,
  type CapacityInput,
  type CapacityRates,
  type CapacityStatus,
  type RegisterRow,
} from "./capacity-core";

export type CapacityRequest = CapacityInput & {
  id: string;
  family: string;
  vcpusPerUnit: number;
  totalVcpus: number;
  currency: string;
  rates: CapacityRates | null;
  monthlyEstimate: number | null;
  pricedAt: string | null;
  status: CapacityStatus;
  requestedBy: { id: string; name: string } | null;
  decidedBy: { id: string; name: string } | null;
  decisionNote: string;
  fulfilmentRef: string;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  decidedAt: string | null;
  fulfilledAt: string | null;
};

export type CapacityEvent = { id: string; action: string; fromStatus: string | null; toStatus: string; note: string; actor: string; createdAt: string };
export type CapacityQuota = { region: string; family: string; vcpuLimit: number; updatedAt: string };

type Row = {
  id: string;
  title: string;
  sku: string;
  region: string;
  quantity: number | string;
  vcpus_per_unit: number | string;
  family: string;
  environment: CapacityEnvironment;
  workload: string;
  support_ticket: string | null;
  placement: "regional" | "zonal" | null;
  zone: number | string | null;
  justification: string;
  needed_by: string | Date | null;
  term_months: number | string;
  commitment: CapacityCommitment;
  currency: string;
  rates: CapacityRates | string | null;
  monthly_estimate: string | number | null;
  priced_at: string | null;
  status: CapacityStatus;
  requested_by: string | null;
  requester_name: string | null;
  decided_by: string | null;
  decider_name: string | null;
  decision_note: string;
  fulfilment_ref: string;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  decided_at: string | null;
  fulfilled_at: string | null;
};

const SELECT = `select r.*,
  coalesce(nullif(ru.display_name, ''), ru.username) as requester_name,
  coalesce(nullif(du.display_name, ''), du.username) as decider_name
  from capacity_requests r
  left join users ru on ru.id = r.requested_by
  left join users du on du.id = r.decided_by`;

const iso = (value: string | null) => (value ? new Date(value).toISOString() : null);

function dateOnly(value: string | Date | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function toRequest(row: Row): CapacityRequest {
  const quantity = Number(row.quantity);
  const vcpusPerUnit = Number(row.vcpus_per_unit);
  const rates = typeof row.rates === "string" ? (JSON.parse(row.rates) as CapacityRates) : row.rates;
  return {
    id: row.id,
    title: row.title,
    sku: row.sku,
    region: row.region,
    quantity,
    family: row.family,
    vcpusPerUnit,
    totalVcpus: quantity * vcpusPerUnit,
    environment: row.environment,
    workload: row.workload,
    supportTicket: row.support_ticket ?? "",
    placement: row.placement ?? "regional",
    zone: row.zone == null ? null : Number(row.zone),
    justification: row.justification,
    neededBy: dateOnly(row.needed_by),
    termMonths: Number(row.term_months),
    commitment: row.commitment,
    currency: row.currency,
    rates: rates ?? null,
    monthlyEstimate: row.monthly_estimate == null ? null : Number(row.monthly_estimate),
    pricedAt: iso(row.priced_at),
    status: row.status,
    requestedBy: row.requested_by ? { id: row.requested_by, name: row.requester_name ?? "" } : null,
    decidedBy: row.decided_by ? { id: row.decided_by, name: row.decider_name ?? "" } : null,
    decisionNote: row.decision_note,
    fulfilmentRef: row.fulfilment_ref,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    submittedAt: iso(row.submitted_at),
    decidedAt: iso(row.decided_at),
    fulfilledAt: iso(row.fulfilled_at),
  };
}

function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

/** Linux rates for one SKU in one region: pay as you go, savings plans and reservations. */
export async function capacityRates(sku: string, region: string, currency = "USD"): Promise<CapacityRates | null> {
  let items: RetailItem[] = [];
  try {
    const result = await queryPrices({
      filter: `serviceName eq 'Virtual Machines' and armSkuName eq '${escapeOData(sku)}' and armRegionName eq '${escapeOData(region)}'`,
      currency,
      maxPages: 2,
      ttlMs: 6 * 60 * 60 * 1000,
    });
    items = selectCurrent(result.items);
  } catch {
    return null;
  }
  const rates: CapacityRates = {};
  for (const item of items) {
    if (/windows/i.test(item.productName) || /spot|low priority/i.test(`${item.skuName} ${item.meterName}`)) continue;
    if (item.type === "Consumption") {
      rates.payg = item.retailPrice;
      for (const plan of item.savingsPlan ?? []) {
        if (plan.term === "1 Year") rates.sp1 = plan.retailPrice;
        if (plan.term === "3 Years") rates.sp3 = plan.retailPrice;
      }
    } else if (item.type === "Reservation") {
      if (item.reservationTerm === "1 Year") rates.ri1 = item.retailPrice;
      if (item.reservationTerm === "3 Years") rates.ri3 = item.retailPrice;
    }
  }
  return rates.payg != null || rates.ri1 != null ? rates : null;
}

export async function listCapacityRequests(): Promise<CapacityRequest[]> {
  const rows = await sql<Row>(`${SELECT} where r.org_id = $1 order by r.updated_at desc limit 500`, [orgId()]);
  return rows.map(toRequest);
}

export async function getCapacityRequest(id: string): Promise<{ request: CapacityRequest; events: CapacityEvent[] } | null> {
  const rows = await sql<Row>(`${SELECT} where r.id = $1 and r.org_id = $2`, [id, orgId()]);
  if (!rows[0]) return null;
  const events = await sql<{ id: string; action: string; from_status: string | null; to_status: string; note: string; actor: string | null; created_at: string }>(
    `select e.id, e.action, e.from_status, e.to_status, e.note, coalesce(nullif(u.display_name, ''), u.username) as actor, e.created_at
     from capacity_request_events e left join users u on u.id = e.actor_id
     where e.request_id = $1 and e.org_id = $2 order by e.created_at, e.id`,
    [id, orgId()],
  );
  return {
    request: toRequest(rows[0]),
    events: events.map((event) => ({ id: event.id, action: event.action, fromStatus: event.from_status, toStatus: event.to_status, note: event.note, actor: event.actor ?? "Removed user", createdAt: new Date(event.created_at).toISOString() })),
  };
}

async function logEvent(requestId: string, actorId: string, action: string, from: CapacityStatus | null, to: CapacityStatus, note = "") {
  await sql(
    `insert into capacity_request_events (id, request_id, org_id, actor_id, action, from_status, to_status, note) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [newId("cev"), requestId, orgId(), actorId, action, from, to, note.slice(0, 2000)],
  );
}

function sizing(sku: string): { family: string; vcpus: number } {
  return { family: quotaFamily(sku), vcpus: getVmSpec(sku).vcpus };
}

export async function createCapacityRequest(userId: string, input: unknown, submit: boolean): Promise<{ ok: true; request: CapacityRequest } | { ok: false; error: string }> {
  const reference = await getReference();
  const parsed = sanitizeCapacityInput(input, (region) => zonesIn(reference, region).zones);
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  const { family, vcpus } = sizing(value.sku);
  const rates = await capacityRates(value.sku, value.region);
  const id = newId("cap");
  const status: CapacityStatus = submit ? "submitted" : "draft";
  await sql(
    `insert into capacity_requests (id, org_id, title, sku, region, quantity, vcpus_per_unit, family, environment, workload, justification, needed_by, term_months,
       commitment, rates, monthly_estimate, priced_at, status, requested_by, submitted_at, support_ticket, placement, zone)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, case when $15::jsonb is null then null else now() end, $17, $18,
       case when $17 = 'submitted' then now() else null end, $19, $20, $21)`,
    [id, orgId(), value.title, value.sku, value.region, value.quantity, vcpus, family, value.environment, value.workload, value.justification, value.neededBy, value.termMonths,
      value.commitment, rates ? JSON.stringify(rates) : null, monthlyFor(rates, value.quantity, value.commitment), status, userId, value.supportTicket, value.placement, value.zone],
  );
  await logEvent(id, userId, "created", null, "draft");
  if (submit) await logEvent(id, userId, "submit", "draft", "submitted");
  const created = await getCapacityRequest(id);
  return created ? { ok: true, request: created.request } : { ok: false, error: "The request could not be saved." };
}

export async function updateCapacityRequest(id: string, userId: string, canApprove: boolean, input: unknown): Promise<{ ok: true; request: CapacityRequest } | { ok: false; error: string; status?: number }> {
  const current = await getCapacityRequest(id);
  if (!current) return { ok: false, error: "Capacity request not found.", status: 404 };
  if (current.request.requestedBy?.id !== userId && !canApprove) return { ok: false, error: "Only the requester or a capacity approver can edit this request.", status: 403 };
  if (current.request.status !== "draft") return { ok: false, error: "Only a draft can be edited. Reopen the request first.", status: 409 };
  const reference = await getReference();
  const parsed = sanitizeCapacityInput(input, (region) => zonesIn(reference, region).zones);
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  const { family, vcpus } = sizing(value.sku);
  const rates = await capacityRates(value.sku, value.region);
  await sql(
    `update capacity_requests set title = $3, sku = $4, region = $5, quantity = $6, vcpus_per_unit = $7, family = $8, environment = $9, workload = $10, justification = $11,
       needed_by = $12, term_months = $13, commitment = $14, rates = $15::jsonb, monthly_estimate = $16, priced_at = case when $15::jsonb is null then priced_at else now() end, support_ticket = $17, placement = $18, zone = $19, updated_at = now()
     where id = $1 and org_id = $2`,
    [id, orgId(), value.title, value.sku, value.region, value.quantity, vcpus, family, value.environment, value.workload, value.justification, value.neededBy, value.termMonths,
      value.commitment, rates ? JSON.stringify(rates) : null, monthlyFor(rates, value.quantity, value.commitment), value.supportTicket, value.placement, value.zone],
  );
  await logEvent(id, userId, "edited", "draft", "draft");
  const updated = await getCapacityRequest(id);
  return updated ? { ok: true, request: updated.request } : { ok: false, error: "Capacity request not found.", status: 404 };
}

export async function transitionCapacityRequest(
  id: string,
  userId: string,
  canApprove: boolean,
  action: CapacityAction,
  note: string,
  reference: string,
): Promise<{ ok: true; request: CapacityRequest; warning: string } | { ok: false; error: string; status?: number }> {
  const current = await getCapacityRequest(id);
  if (!current) return { ok: false, error: "Capacity request not found.", status: 404 };
  const request = current.request;
  const step = nextStatus(request.status, action, { isRequester: request.requestedBy?.id === userId, canApprove }, note);
  if (!step.ok) return { ok: false, error: step.error, status: 409 };
  let warning = "";
  if (action === "approve" || action === "submit") {
    const register = await capacityRegisterForOrg();
    const row = register.find((item) => item.region === request.region && item.family.toLowerCase() === request.family.toLowerCase());
    warning = quotaWarning(row, request.totalVcpus);
  }
  // Re-price on submit so the approver decides on current figures.
  const rates = action === "submit" ? await capacityRates(request.sku, request.region) : null;
  const ref = reference.trim().slice(0, 200);
  const changed = await sql<{ id: string }>(
    `update capacity_requests set status = $3, updated_at = now(),
       submitted_at = case when $3 = 'submitted' then now() else submitted_at end,
       decided_at = case when $3 in ('approved', 'rejected') then now() else decided_at end,
       decided_by = case when $3 in ('approved', 'rejected') then $4 else decided_by end,
       decision_note = case when $3 in ('approved', 'rejected') then $5 else decision_note end,
       fulfilled_at = case when $3 = 'fulfilled' then now() else fulfilled_at end,
       fulfilment_ref = case when $3 = 'fulfilled' then $6 else fulfilment_ref end,
       rates = case when $7::jsonb is null then rates else $7::jsonb end,
       monthly_estimate = case when $7::jsonb is null then monthly_estimate else $8 end,
       priced_at = case when $7::jsonb is null then priced_at else now() end
     where id = $1 and org_id = $2 and status = $9
     returning id`,
    [id, orgId(), step.status, userId, note.trim().slice(0, 2000), ref, rates ? JSON.stringify(rates) : null, monthlyFor(rates, request.quantity, request.commitment), request.status],
  );
  if (!changed.length) return { ok: false, error: "The request changed while you were looking at it. Refresh and try again.", status: 409 };
  await logEvent(id, userId, action, request.status, step.status, [note.trim(), ref ? `Reference: ${ref}` : ""].filter(Boolean).join(" · "));
  const updated = await getCapacityRequest(id);
  return updated ? { ok: true, request: updated.request, warning } : { ok: false, error: "Capacity request not found.", status: 404 };
}

export async function listQuotas(): Promise<CapacityQuota[]> {
  const rows = await sql<{ region: string; family: string; vcpu_limit: number | string; updated_at: string }>(
    "select region, family, vcpu_limit, updated_at from capacity_quotas where org_id = $1 order by region, family",
    [orgId()],
  );
  return rows.map((row) => ({ region: row.region, family: row.family, vcpuLimit: Number(row.vcpu_limit), updatedAt: new Date(row.updated_at).toISOString() }));
}

export async function setQuota(userId: string, input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const region = String(raw.region ?? "").trim().toLowerCase();
  const family = String(raw.family ?? "").trim().replace(/^Standard_/i, "").slice(0, 60);
  const limit = Math.floor(Number(raw.vcpuLimit));
  if (!/^[a-z0-9]{3,40}$/.test(region)) return { ok: false, error: "Choose a region." };
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(family)) return { ok: false, error: "Enter a VM family such as Ds_v5." };
  if (raw.vcpuLimit === null || raw.vcpuLimit === "") {
    await sql("delete from capacity_quotas where org_id = $1 and region = $2 and lower(family) = lower($3)", [orgId(), region, family]);
    return { ok: true };
  }
  if (!Number.isFinite(limit) || limit < 0 || limit > 1_000_000) return { ok: false, error: "The vCPU quota must be a whole number from 0 to 1,000,000." };
  await sql(
    `insert into capacity_quotas (org_id, region, family, vcpu_limit, updated_by) values ($1, $2, $3, $4, $5)
     on conflict (org_id, region, family) do update set vcpu_limit = excluded.vcpu_limit, updated_by = excluded.updated_by, updated_at = now()`,
    [orgId(), region, family, limit, userId],
  );
  return { ok: true };
}

export async function capacityRegisterForOrg(): Promise<RegisterRow[]> {
  const [requests, quotas] = await Promise.all([listCapacityRequests(), listQuotas()]);
  return capacityRegister(
    requests.map((request) => ({ id: request.id, sku: request.sku, region: request.region, family: request.family, quantity: request.quantity, vcpusPerUnit: request.vcpusPerUnit, status: request.status, monthlyEstimate: request.monthlyEstimate })),
    quotas,
  );
}
