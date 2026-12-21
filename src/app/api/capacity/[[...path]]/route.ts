import { rateLimit, type SessionUser } from "@/lib/auth";
import { checkPermission, recordAudit } from "@/lib/rbac";
import {
  capacityRates,
  capacityRegisterForOrg,
  createCapacityRequest,
  getCapacityRequest,
  listCapacityRequests,
  listQuotas,
  setQuota,
  transitionCapacityRequest,
  updateCapacityRequest,
} from "@/lib/capacity";
import { isCapacityAction, priceOptions, quotaFamily } from "@/lib/capacity-core";
import { stringValue, readBody, json, param } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("capacity", capacityRoute);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function capacityRoute(request: Request, user: SessionUser, slug: string) {
  const canApprove = await checkPermission(user.id, "capacity:approve", { resourceType: "workspace" });
  if (slug === "capacity" && request.method === "GET") {
    const [requests, register, quotas] = await Promise.all([listCapacityRequests(), capacityRegisterForOrg(), listQuotas()]);
    return json({ requests, register, quotas, canApprove, userId: user.id });
  }
  if (slug === "capacity/estimate" && request.method === "GET") {
    const sku = param(request, "sku");
    const region = param(request, "region");
    if (!/^Standard_[A-Za-z0-9_-]{2,60}$/.test(sku) || !/^[a-z0-9]{3,40}$/.test(region)) return json({ error: "Choose a VM size and a region." }, 400);
    const quantity = Math.min(Math.max(Math.floor(Number(param(request, "quantity")) || 1), 1), 10000);
    const termMonths = Math.min(Math.max(Math.floor(Number(param(request, "termMonths")) || 12), 1), 60);
    if (!(await rateLimit(`capacity-estimate:${user.id}`, 240, 60 * 60))) return json({ error: "Too many estimates in the last hour. Try again later." }, 429);
    const rates = await capacityRates(sku, region);
    if (!rates) return json({ error: `No Linux price was found for ${sku} in ${region}. The size may not be offered there.` }, 404);
    return json({ rates, family: quotaFamily(sku), options: priceOptions(rates, quantity, termMonths) });
  }
  if (slug === "capacity/requests" && request.method === "POST") {
    if (!(await rateLimit(`capacity-create:${user.id}`, 60, 60 * 60))) return json({ error: "Too many requests in the last hour. Try again later." }, 429);
    const body = await readBody(request);
    const submit = Boolean(body && typeof body === "object" && (body as Record<string, unknown>).submit === true);
    const result = await createCapacityRequest(user.id, body, submit);
    if (result.ok) await recordAudit(user.id, submit ? "capacity_request_submitted" : "capacity_request_created", "success", "capacity_request", result.request.id);
    return result.ok ? json({ request: result.request }, 201) : json({ error: result.error }, 400);
  }
  const one = slug.match(/^capacity\/requests\/(cap_[a-f0-9]{24})$/);
  if (one && request.method === "GET") {
    const found = await getCapacityRequest(one[1]);
    return found ? json({ ...found, canApprove }) : json({ error: "Capacity request not found." }, 404);
  }
  if (one && request.method === "PATCH") {
    const result = await updateCapacityRequest(one[1], user.id, canApprove, await readBody(request));
    if (result.ok) await recordAudit(user.id, "capacity_request_edited", "success", "capacity_request", one[1]);
    return result.ok ? json({ request: result.request }) : json({ error: result.error }, result.status ?? 400);
  }
  const step = slug.match(/^capacity\/requests\/(cap_[a-f0-9]{24})\/transition$/);
  if (step && request.method === "POST") {
    const body = await readBody(request);
    const action = body && typeof body === "object" ? (body as Record<string, unknown>).action : undefined;
    if (!isCapacityAction(action)) return json({ error: "Unknown action." }, 400);
    const result = await transitionCapacityRequest(step[1], user.id, canApprove, action, stringValue(body, "note"), stringValue(body, "reference"));
    if (result.ok) await recordAudit(user.id, `capacity_request_${action}`, "success", "capacity_request", step[1]);
    return result.ok ? json({ request: result.request, warning: result.warning }) : json({ error: result.error }, result.status ?? 400);
  }
  if (slug === "capacity/quotas" && request.method === "POST") {
    if (!canApprove) return json({ error: "Only capacity approvers can record quotas." }, 403);
    const result = await setQuota(user.id, await readBody(request));
    if (result.ok) await recordAudit(user.id, "capacity_quota_set", "success", "capacity_quota", "");
    return result.ok ? json({ ok: true, register: await capacityRegisterForOrg() }) : json({ error: result.error }, 400);
  }
  return json({ error: "Not found." }, 404);
}
