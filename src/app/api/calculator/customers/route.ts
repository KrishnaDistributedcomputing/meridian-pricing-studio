import { userFromRequest } from "@/lib/auth";
import type { Customer } from "@/lib/customer-terms";
import { sql } from "@/lib/db";
import { checkPermission } from "@/lib/rbac";
import { orgId, runInOrg } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PricingRow = Pick<Customer, "id" | "name" | "agreement" | "currency" | "region"> & { discount_pct: string | number };

function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
}

export async function GET(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return respond({ error: "Sign in required." }, 401);
    if (!user.orgId) return respond({ error: "Select an organization first." }, 403);
    return await runInOrg(user.orgId, async () => {
      // Authors use customer terms when creating a sheet. A grant on one sheet alone is insufficient.
      const scope = { resourceType: "workspace" } as const;
      const allowed = await checkPermission(user.id, "sheets:create", scope)
        || await checkPermission(user.id, "customers:manage", scope)
        || await checkPermission(user.id, "sheets:view_negotiated_pricing", scope);
      if (!allowed) return respond({ error: "Customer terms are unavailable for this account." }, 403);
      const rows = await sql<PricingRow>(
        `select id, name, agreement, discount_pct, currency, region
           from customers where org_id = $1 and status = 'active'
           order by lower(name), id`,
        [orgId()],
      );
      const customers = rows.map(({ id, name, agreement, discount_pct, currency, region }) => ({
        id, name, agreement, discountPct: agreement === "payg" ? 0 : Number(discount_pct), currency, region,
      }));
      return respond({ customers });
    });
  } catch {
    return respond({ error: "Customer pricing is temporarily unavailable." }, 503);
  }
}
