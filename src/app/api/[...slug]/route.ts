import { getReference } from "@/lib/reference";
import { getAzureNews } from "@/lib/azure-news";
import { REGIONS } from "@/lib/azure/regions";
import { buildVmView } from "@/lib/azure/vm-view";
import { clientKey, rateLimit, type SessionUser } from "@/lib/auth";
import { sheetToCsv } from "@/lib/export-bom";
import { searchSpecs } from "@/lib/vm/specs";
import { sheetFromToken } from "@/lib/sheets";
import { templateList } from "@/lib/templates";
import { checkPermission } from "@/lib/rbac";
import { PERMISSIONS } from "@/lib/rbac-catalog";
import { inviteDetails } from "@/lib/orgs";
import { runInOrg } from "@/lib/tenant";
import { listActivity, withActivity } from "@/lib/activity";
import { scopeFromQuery } from "@/lib/activity-core";
import { json, csvResponse, param } from "@/app/api/_shared/http";
import { handleRequest, currentUser } from "@/app/api/_shared/request";
import { orgRoute } from "./organizations";
import { publicAuth, accountRoute, publicUser } from "./auth";
import { aiPrices } from "./ai-prices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ slug: string[] }> };

export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

// Account and organization setup can run before a user has selected a workspace.
async function dispatch(request: Request, ctx: Ctx) {
  const slug = (await ctx.params).slug.join("/");
  return handleRequest(request, async () => {
    if (slug === "health") return json({ ok: true });
    if (slug === "reference" && request.method === "GET") {
      return Response.json(await getReference(), { headers: { "cache-control": "public, max-age=300, stale-while-revalidate=3600" } });
    }
    if (slug.startsWith("auth/")) {
      const response = await publicAuth(request, slug);
      if (response) return response;
    }
    if (slug === "azure-news" && request.method === "GET") return azureNews(request);
    if (slug.startsWith("vm/") && request.method === "GET") return publicVm(request, decodeURIComponent(slug.slice(3)));
    if (slug === "ai/prices" && (request.method === "GET" || request.method === "HEAD")) return aiPrices(request);
    if (slug.startsWith("shared/")) return shared(request, slug.slice("shared/".length));
    const inviteLookup = slug.match(/^invites\/([A-Za-z0-9_-]{20,80})$/);
    if (inviteLookup && request.method === "GET") {
      if (!(await rateLimit(`invite-lookup:${clientKey(request)}`, 30, 60 * 15))) return json({ error: "Too many requests. Wait a few minutes." }, 429);
      const invite = await inviteDetails(inviteLookup[1]);
      return invite ? json({ invite: { orgName: invite.orgName, role: invite.role } }) : json({ error: "This invite is no longer valid. Ask for a new one." }, 404);
    }

    const user = await currentUser(request);
    // Signed-out visitors are normal on public pages: answer 200 so browsers do not log an error.
    if (slug === "auth/session" && request.method === "GET") return json({ user: user ? publicUser(user) : null });
    if (!user) return json({ error: "Sign in required." }, 401);

    if (slug === "activity" && request.method === "GET") {
      if (!user.orgId) return json({ items: [] });
      return await runInOrg(user.orgId, () => activityRoute(request, user));
    }
    // Every successful change below also adds a line to the page audit trail.
    return await withActivity("app", request, slug.split("/"), user, async () => {
      if (slug.startsWith("auth/")) {
        const response = await accountRoute(request, slug, user);
        if (response) return response;
      }
      const orgResponse = await orgRoute(request, slug, user);
      if (orgResponse) return orgResponse;
      if (!user.orgId) return json({ error: "Join or create an organization to continue.", code: "no_org" }, 403);
      if (slug === "auth/permissions" && request.method === "GET") {
        // Workspace-wide permissions, so pages can hide what this person can't use. The server still checks every action.
        const granted = await runInOrg(user.orgId, () => Promise.all(PERMISSIONS.map(async (permission) => (await checkPermission(user.id, permission, { resourceType: "workspace" })) ? permission : null)));
        return json({ permissions: granted.filter(Boolean) });
      }
      return runInOrg(user.orgId, () => {
        if (slug === "regions") return json({ regions: REGIONS });
        if (slug === "vm-specs") return json({ specs: searchSpecs(param(request, "q"), 50).map((spec) => ({ sku: spec.sku, vcpus: spec.vcpus, memoryGiB: spec.memoryGiB, architecture: spec.architecture, computeClass: spec.computeClass, computeNote: spec.computeNote })) });
        if (slug === "templates") return json({ templates: templateList() });
        return json({ error: "Not found." }, 404);
      });
    });
  }, slug.startsWith("auth/"));
}

/** The short audit trail at the foot of a studio page. */
async function activityRoute(request: Request, user: SessionUser): Promise<Response> {
  const scope = scopeFromQuery(param(request, "scope"), param(request, "id"));
  if (!scope) return json({ error: "Name a page." }, 400);
  // The Recent changes page asks for a longer list than a page's trail.
  const length = Math.min(Math.max(Number(param(request, "limit")) || 6, 1), 100);
  return json({ items: await listActivity(user, scope, length) });
}

async function azureNews(request: Request) {
  if (!(await rateLimit(`news:${clientKey(request)}`, 60, 60))) return json({ error: "Too many news requests. Wait a minute." }, 429);
  return json(await getAzureNews());
}

async function publicVm(request: Request, sku: string) {
  if (!(await rateLimit(`vm:${clientKey(request)}`, 30, 60))) return json({ error: "Too many price lookups. Wait a minute." }, 429);
  if (!(await rateLimit("vm:global", 180, 60))) return json({ error: "Price lookups are paused for a moment." }, 429);
  return json(await buildVmView(sku, param(request, "currency") || "USD", param(request, "region") || "canadacentral"));
}

async function shared(request: Request, rest: string) {
  const [token, extra] = rest.split("/");
  const sheet = await sheetFromToken(token);
  if (!sheet) return json({ error: "This link is no longer active." }, 404);
  if (extra === "csv") return csvResponse(sheet.name, sheetToCsv(sheet.document));
  if (request.method !== "GET") return json({ error: "Not found." }, 404);
  return json({ name: sheet.name, document: sheet.document });
}
