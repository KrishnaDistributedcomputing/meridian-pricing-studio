import { assertSameOrigin, rateLimit, userFromRequest } from "@/lib/auth";
import { runInOrg } from "@/lib/tenant";
import { withActivity } from "@/lib/activity";
import {
  checkPermission,
  createAssignment,
  createRole,
  deleteAssignment,
  deleteRole,
  listAssignments,
  listAudit,
  listRoles,
  updateRole,
} from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path?: string[] }> };

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function GET(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function POST(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function PATCH(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}
export async function DELETE(request: Request, ctx: Ctx) {
  return handle(request, ctx);
}

async function handle(request: Request, ctx: Ctx) {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Sign in required." }, 401);
    if (!user.orgId) return json({ error: "Join or create an organization to continue.", code: "no_org" }, 403);
    // Every query below reads the organization from this scope, so none can cross tenants.
    const path = (await ctx.params).path ?? [];
    // Every successful change also adds a line to the page audit trail.
    return await runInOrg(user.orgId, () => withActivity("admin", request, path, user, async () => {
      if (path[0] === "roles" && path.length === 1 && request.method === "GET") {
        if (!(await checkPermission(user.id, "admin:manage_rbac", { resourceType: "workspace" }))) return json({ error: "You do not have permission to manage roles." }, 403);
        return json({ roles: await listRoles() });
      }
      if (path[0] === "roles" && path.length === 1 && request.method === "POST") {
        if (!(await rateLimit(`rbac:${user.id}`, 40, 60 * 60))) return json({ error: "Too many role changes. Wait a while." }, 429);
        const result = await createRole(user.id, await request.json());
        return result.ok ? json({ role: result.role }, 201) : json({ error: result.error }, result.status);
      }
      if (path[0] === "roles" && path[1] && request.method === "PATCH") {
        if (!(await rateLimit(`rbac:${user.id}`, 40, 60 * 60))) return json({ error: "Too many role changes. Wait a while." }, 429);
        const result = await updateRole(user.id, decodeURIComponent(path[1]), await request.json());
        return result.ok ? json({ role: result.role }) : json({ error: result.error }, result.status);
      }
      if (path[0] === "roles" && path[1] && request.method === "DELETE") {
        if (!(await rateLimit(`rbac:${user.id}`, 40, 60 * 60))) return json({ error: "Too many role changes. Wait a while." }, 429);
        const result = await deleteRole(user.id, decodeURIComponent(path[1]));
        return result.ok ? json({ ok: true }) : json({ error: result.error }, result.status);
      }
      if (path[0] === "assignments" && path.length === 1 && request.method === "GET") {
        if (!(await checkPermission(user.id, "admin:manage_rbac", { resourceType: "workspace" }))) return json({ error: "You do not have permission to manage roles." }, 403);
        return json({ assignments: await listAssignments() });
      }
      if (path[0] === "assignments" && path.length === 1 && request.method === "POST") {
        if (!(await rateLimit(`rbac:${user.id}`, 40, 60 * 60))) return json({ error: "Too many role changes. Wait a while." }, 429);
        const result = await createAssignment(user.id, await request.json());
        return result.ok ? json({ assignment: result.assignment }, 201) : json({ error: result.error }, result.status);
      }
      if (path[0] === "assignments" && path[1] && request.method === "DELETE") {
        if (!(await rateLimit(`rbac:${user.id}`, 40, 60 * 60))) return json({ error: "Too many role changes. Wait a while." }, 429);
        const result = await deleteAssignment(user.id, decodeURIComponent(path[1]));
        return result.ok ? json({ ok: true }) : json({ error: result.error }, result.status);
      }
      if (path[0] === "audit" && request.method === "GET") {
        const result = await listAudit(user.id);
        return result.ok ? json({ events: result.events }) : json({ error: result.error }, result.status);
      }
      return json({ error: "That admin action does not exist." }, 404);
    }));
  } catch (error) {
    const status = error instanceof Error && "status" in error ? Number((error as { status?: number }).status) : 500;
    return json({ error: error instanceof Error ? error.message : "Request failed." }, status >= 400 && status < 600 ? status : 500);
  }
}
