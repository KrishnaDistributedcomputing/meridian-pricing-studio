import { rateLimit, userFromRequest } from "@/lib/auth";
import { getDeploymentResources } from "@/lib/deployment-resources";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Sign in required." }, 401);
    // Metrics span all organizations sharing this deployment.
    if (!user.orgId || !user.platformAdmin) return json({ error: "Platform administrator access required." }, 403);
    const params = new URL(request.url).searchParams;
    const days = params.get("days") ?? "1";
    if (params.size > 1 || (params.size && !params.has("days")) || (days !== "1" && days !== "7")) {
      return json({ error: "Choose 1 or 7 days." }, 400);
    }
    if (!(await rateLimit("deployment:" + user.id, 30, 60))) {
      return json({ error: "Too many requests. Try again in a minute." }, 429);
    }
    return json(await getDeploymentResources(days === "7" ? 7 : 1));
  } catch {
    return json({ error: "Azure usage is temporarily unavailable. Try again later." }, 503);
  }
}
