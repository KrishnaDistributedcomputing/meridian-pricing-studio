import { rateLimit, type SessionUser } from "@/lib/auth";
import { checkPermission, recordAudit } from "@/lib/rbac";
import { createCustomer, deleteCustomer, getCustomer, listCustomers, setCustomerStatus, updateCustomer } from "@/lib/customers";
import { readBody, json } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("customers", customersRoute);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function customersRoute(request: Request, user: SessionUser, slug: string) {
  const canManage = await checkPermission(user.id, "customers:manage", { resourceType: "workspace" });
  if (slug === "customers" && request.method === "GET") return json({ customers: await listCustomers(), canManage });
  if (request.method !== "GET" && !canManage) return json({ error: "Only workspace administrators can change customers." }, 403);
  if (slug === "customers" && request.method === "POST") {
    if (!(await rateLimit(`customers:${user.id}`, 60, 60 * 60))) return json({ error: "Too many customers were created just now." }, 429);
    const result = await createCustomer(user.id, await readBody(request));
    if (result.ok) await recordAudit(user.id, "customer_created", "success", "customer", result.customer.id);
    return result.ok ? json({ customer: result.customer }, 201) : json({ error: result.error }, 400);
  }
  const one = slug.match(/^customers\/([^/]+)$/);
  if (!one) return json({ error: "Not found." }, 404);
  const id = decodeURIComponent(one[1]);
  if (request.method === "GET") {
    const customer = await getCustomer(id);
    return customer ? json({ customer, canManage }) : json({ error: "Customer not found." }, 404);
  }
  if (request.method === "PATCH") {
    const body = await readBody(request);
    const status = body && typeof body === "object" ? (body as { status?: unknown }).status : undefined;
    const statusOnly = body && typeof body === "object" && Object.keys(body).length === 1;
    if (statusOnly && (status === "active" || status === "archived")) {
      if (!(await setCustomerStatus(id, status))) return json({ error: "Customer not found." }, 404);
      await recordAudit(user.id, status === "archived" ? "customer_archived" : "customer_restored", "success", "customer", id);
      return json({ customer: await getCustomer(id) });
    }
    const result = await updateCustomer(id, body);
    if (result.ok) await recordAudit(user.id, "customer_updated", "success", "customer", id);
    return result.ok ? json({ customer: result.customer, sheetsUpdated: result.sheetsUpdated }) : json({ error: result.error }, result.status ?? 400);
  }
  if (request.method === "DELETE") {
    const result = await deleteCustomer(id);
    if (result.ok) await recordAudit(user.id, "customer_deleted", "success", "customer", id);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, result.status ?? 400);
  }
  return json({ error: "Method not allowed." }, 405);
}
