import { connectionFailure } from "@/lib/pg-pool";
import { cookies } from "next/headers";
import { assertSameOrigin, userFromRequest, userFromToken, type SessionUser } from "@/lib/auth";
import { runInOrg } from "@/lib/tenant";
import { withActivity } from "@/lib/activity";
import { json } from "./http";

/** Apply the same origin policy and JSON error handling to all application routes. */
export async function handleRequest(request: Request, handler: () => Promise<Response>, accountRequest = false): Promise<Response> {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);
    return await handler();
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
    if (accountRequest && !(status >= 400 && status < 500)) {
      const failure = connectionFailure(error);
      console.error("Account request failed", failure ?? "UNKNOWN");
      return json({ error: "Meridian could not confirm your request. Try again shortly." }, failure || status === 503 ? 503 : 500);
    }
    const message = error instanceof Error ? error.message : "Something went wrong.";
    if (status >= 500) console.error(message);
    return json({ error: status >= 500 ? "Something went wrong." : message }, status >= 400 && status < 600 ? status : 500);
  }
}

export async function currentUser(request: Request): Promise<SessionUser | null> {
  const direct = await userFromRequest(request);
  if (direct) return direct;
  const jar = await cookies();
  return userFromToken(jar.get("meridian_session")?.value);
}

type Context = { params: Promise<{ path?: string[] }> };
type Handler = (request: Request, user: SessionUser, slug: string) => Promise<Response>;
type PublicRead = (request: Request, slug: string) => Promise<Response | null>;

/**
 * Preserve the complete path for the activity log, including the fixed Next.js segment.
 * Only explicitly public reads can run before sign-in. Every write requires an organization.
 */
export function organizationRoute(prefix: string, handler: Handler, publicRead?: PublicRead) {
  return async function dispatch(request: Request, ctx: Context) {
    return handleRequest(request, async () => {
      const path = [prefix, ...((await ctx.params).path ?? [])];
      const slug = path.join("/");
      if (publicRead && (request.method === "GET" || request.method === "HEAD")) {
        const response = await publicRead(request, slug);
        if (response) return response;
      }
      const user = await currentUser(request);
      if (!user) return json({ error: "Sign in required." }, 401);
      return withActivity("app", request, path, user, async () => {
        if (!user.orgId) return json({ error: "Join or create an organization to continue.", code: "no_org" }, 403);
        return runInOrg(user.orgId, () => handler(request, user, slug));
      });
    });
  };
}
