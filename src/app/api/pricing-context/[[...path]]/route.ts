import { buildStatus, buildStep, listServiceContexts, serviceDetail } from "@/lib/pricing-context/store";
import { rateLimit, type SessionUser } from "@/lib/auth";
import { json, param } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";
import { pricingContextCron } from "@/app/api/_shared/cron";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("pricing-context", pricingContextRoute, publicRead);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function publicRead(request: Request, slug: string) {
  if (slug === "pricing-context/cron" && request.method === "GET") return pricingContextCron(request);
  // The Azure pricing context is public reference data, read from its own database.
  if (slug === "pricing-context") {
    const result = await listServiceContexts(param(request, "q"));
    return json(result, 200, { "cache-control": "public, max-age=300, stale-while-revalidate=3600" });
  }
  if (slug === "pricing-context/service") {
    const name = param(request, "name");
    if (!name || name.length > 140) return json({ error: "Name a service." }, 400);
    return json(await serviceDetail(name), 200, { "cache-control": "public, max-age=300, stale-while-revalidate=3600" });
  }
  return null;
}

async function pricingContextRoute(request: Request, user: SessionUser, slug: string) {
  if (slug === "pricing-context/status" || slug === "pricing-context/build") {
    // The pricing context is shared by every organization, so only platform administrators rebuild it.
    if (!user.platformAdmin) return json({ error: "Only platform administrators can rebuild the pricing context." }, 403);
    if (request.method === "GET") return json(await buildStatus());
    if (request.method === "POST") {
      if (!(await rateLimit(`pricing-context:${user.id}`, 400, 60 * 60))) return json({ error: "Too many rebuild steps. Wait a while." }, 429);
      return json(await buildStep(6, 40_000));
    }
  }
  return json({ error: "Not found." }, 404);
}
