import { randomUUID } from "node:crypto";
import { assertSameOrigin, rateLimit, userFromRequest } from "@/lib/auth";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { CANVAS_FILE_BYTES, parseCanvas, serializeCanvas } from "@/lib/calculator/canvas-file";
import { sql } from "@/lib/db";
import { orgId, runInOrg } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Recheck active membership at the point of access, including writes that
// finish parsing after a membership or organization status changed.
const member = `exists (
  select 1 from memberships m join organizations o on o.id = m.org_id
  where m.org_id = $1 and m.user_id = $2 and o.status = 'active'
)`;
const owned = `org_id = $1 and owner_id = $2 and ${member}`;
const summary = 'id, name, revision, updated_at as "updatedAt"';

function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
}

function missing() {
  return respond({ error: "That design is unavailable." }, 404);
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}

async function read(request: Request, owner: string) {
  const ids = new URL(request.url).searchParams.getAll("id");
  if (!ids.length) {
    const canvases = await sql(
      `select ${summary} from calculator_canvases where ${owned} order by updated_at desc, id`,
      [orgId(), owner],
    );
    return respond({ canvases });
  }
  if (ids.length !== 1 || !validId(ids[0])) return respond({ error: "Choose one saved design." }, 400);
  const [row] = await sql(
    `select ${summary}, document as "json" from calculator_canvases where ${owned} and id = $3`,
    [orgId(), owner, ids[0]],
  );
  return row ? respond(row) : missing();
}

async function save(request: Request, owner: string) {
  if (!(await rateLimit(`canvas-save:${owner}`, 20, 60))) {
    return respond({ error: "Too many saves. Wait a minute and try again." }, 429);
  }
  // The inner file can contain quotes and backslashes that need escaping
  // again in the request envelope. Enforce its own limit in UTF-8 bytes.
  const body = await readBoundedJson(request, 2 * CANVAS_FILE_BYTES + 1024) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.json !== "string" ||
      Object.keys(body).some(key => !["id", "revision", "json"].includes(key))) {
    return respond({ error: "Send the editable design file." }, 400);
  }
  const { id, revision } = body;
  if (id !== undefined || revision !== undefined) {
    if (!validId(id) || typeof revision !== "number" || !Number.isInteger(revision) || revision < 1 || revision > 2147483647) {
      return respond({ error: "Include the saved design ID and current revision to update it." }, 400);
    }
  }
  if (Buffer.byteLength(body.json) > CANVAS_FILE_BYTES) throw new BodyError("Design files must be at most 1 MiB.", 413);
  let name: string;
  let document: string;
  try {
    const data = parseCanvas(body.json);
    name = data.name;
    document = serializeCanvas(data);
  } catch {
    return respond({ error: "Check the design file and try again." }, 400);
  }

  if (id === undefined) {
    const [row] = await sql(
      `insert into calculator_canvases (org_id, owner_id, id, name, document)
       select $1, $2, $3, $4, $5 where ${member} returning ${summary}`,
      [orgId(), owner, randomUUID(), name, document],
    );
    return row ? respond(row) : respond({ error: "Choose an active organization first." }, 403);
  }

  // The compare and increment are atomic. Only the owner can distinguish a
  // revision conflict from an unknown ID.
  const [row] = await sql(
    `update calculator_canvases set name = $4, document = $5, revision = revision + 1, updated_at = now()
     where ${owned} and id = $3 and revision = $6 returning ${summary}`,
    [orgId(), owner, id, name, document, revision],
  );
  if (row) return respond(row);
  const [existing] = await sql(`select id from calculator_canvases where ${owned} and id = $3`, [orgId(), owner, id]);
  return existing ? respond({ error: "This design changed. Reopen the latest revision or save a new copy." }, 409) : missing();
}

async function handle(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return respond({ error: "Sign in required." }, 401);
    if (!user.orgId) return respond({ error: "Choose an active organization first." }, 403);
    if (request.method === "POST") {
      try {
        assertSameOrigin(request);
      } catch {
        return respond({ error: "Save designs from Meridian." }, 403);
      }
      return await runInOrg(user.orgId, () => save(request, user.id));
    }
    return await runInOrg(user.orgId, () => read(request, user.id));
  } catch (error) {
    if (error instanceof BodyError) return respond({ error: error.message }, error.status);
    return respond({ error: "Saved designs are temporarily unavailable. Try again later." }, 503);
  }
}

export { handle as GET, handle as POST };
