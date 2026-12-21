import { assertSameOrigin, userFromRequest } from "@/lib/auth";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { sql } from "@/lib/db";
import { defaultDisplay, isDisplayPatch, validZone, type DisplayPreferences } from "@/lib/display-format";

export const runtime = "nodejs";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return reply({ error: "Save formats from Meridian." }, 403);
  }
  try {
    const user = await userFromRequest(request);
    if (!user) return reply({ error: "Sign in again to save formats." }, 401);
    const body = await readBoundedJson(request, 2048) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)
        || Object.keys(body).some(k => !["username", "change", "deviceZone", "importPrevious"].includes(k))
        || !isDisplayPatch(body.change) || !validZone(body.deviceZone)
        || (body.importPrevious !== undefined && typeof body.importPrevious !== "boolean")) {
      return reply({ error: "Check the selected formats and time zone." }, 400);
    }
    // The name is a stale-tab guard only. The session always identifies the row to update.
    if (body.username !== user.username) return reply({ error: "The signed-in account changed." }, 409);

    // Merge only the fields the user changed. Concurrent saves from another device
    // keep their other fields. Capture a fixed zone on first save unless overridden.
    const [saved] = await sql<{ display_preferences: DisplayPreferences }>(
      `update users
          set display_preferences = coalesce(display_preferences, $2::jsonb) || $3::jsonb
        where id = $1 and (not $4::boolean or display_preferences is null)
        returning display_preferences`,
      [user.id, JSON.stringify({ ...defaultDisplay, timeZone: body.deviceZone }), JSON.stringify(body.change), body.importPrevious === true],
    );
    if (!saved) return reply({ error: "Formats were already saved on another device." }, 409);
    return reply({ displayPreferences: saved.display_preferences });
  } catch (error) {
    if (error instanceof BodyError) return reply({ error: error.message }, error.status);
    return reply({ error: "Could not save your formats. Try again." }, 503);
  }
}
