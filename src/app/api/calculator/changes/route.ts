import { assertSameOrigin, userFromRequest } from "@/lib/auth";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { ChangeError } from "@/lib/calculator/changes";
import { readChanges, writeChange } from "@/lib/calculator/change-store";
import { runInOrg } from "@/lib/tenant";

export const runtime = "nodejs";

function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
}

async function handle(request: Request) {
  if (request.method === "POST") {
    try {
      assertSameOrigin(request);
    } catch {
      return respond({ error: "Submit changes from Meridian." }, 403);
    }
  }
  try {
    const user = await userFromRequest(request);
    if (!user) return respond({ error: "Sign in required." }, 401);
    if (!user.orgId) return respond({ error: "Choose an organization first." }, 403);
    const params = new URL(request.url).searchParams;
    if (request.method === "POST") {
      const input = await readBoundedJson(request, 48 * 1024);
      return respond(await runInOrg(user.orgId, () => writeChange(user, input)));
    }
    if (params.getAll("sheetId").length !== 1) throw new ChangeError("Choose a single sheet.");
    return respond(await runInOrg(user.orgId, () => readChanges(user, params.get("sheetId"))));
  } catch (error) {
    if (error instanceof ChangeError || error instanceof BodyError) return respond({ error: error.message }, error.status);
    return respond({ error: "The change register is unavailable. Try again later." }, 503);
  }
}

export { handle as GET, handle as POST };
