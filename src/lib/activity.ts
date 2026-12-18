import "server-only";

import { sql } from "./db";
import { orgId } from "./tenant";
import { recordAudit } from "./rbac";
import { scrubAuditText } from "./rbac-catalog";

/** Resource types a page can show its recent changes for. */
export const ACTIVITY_TYPES = ["sheet", "customer", "capacity_request", "team", "organization", "estimate"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export type ActivityEvent = { at: string; event: string; actor: string; resourceId: string | null };

/**
 * The last few changes to one resource, or to every resource of a type the caller may see.
 * `visibleIds` limits a type-wide list to resources the caller can open.
 */
export async function recentActivity(type: ActivityType, options: { id?: string; visibleIds?: string[]; limit?: number }): Promise<ActivityEvent[]> {
  const limit = Math.min(Math.max(options.limit ?? 6, 1), 20);
  if (!options.id && options.visibleIds && !options.visibleIds.length) return [];
  const params: unknown[] = [orgId()];
  let scope = "";
  if (options.id) {
    params.push(options.id);
    scope = `= $${params.length}`;
  } else if (options.visibleIds) {
    params.push(options.visibleIds);
    scope = `= any($${params.length}::text[])`;
  }
  params.push(limit);
  const limitMark = `$${params.length}`;
  const rows = type === "estimate"
    ? await sql<{ at: string; event: string; resource_id: string | null; actor: string | null }>(
        `select a.created_at as at, a.event, a.estimate_id as resource_id, coalesce(nullif(u.display_name, ''), u.username) as actor
         from saved_estimate_audit a join saved_estimates e on e.id = a.estimate_id left join users u on u.id = a.actor_id
         where e.org_id = $1 and a.outcome = 'success' ${scope ? `and a.estimate_id ${scope}` : ""}
         order by a.created_at desc limit ${limitMark}`,
        params,
      )
    : await sql<{ at: string; event: string; resource_id: string | null; actor: string | null }>(
        `select a.created_at as at, a.event, a.resource_id, coalesce(nullif(u.display_name, ''), u.username) as actor
         from rbac_audit a left join users u on u.id = a.actor_id
         where a.org_id = $1 and a.resource_type = '${type}' and a.outcome = 'success' ${scope ? `and a.resource_id ${scope}` : ""}
         order by a.created_at desc limit ${limitMark}`,
        params,
      );
  return rows.map((row) => ({
    at: new Date(row.at).toISOString(),
    event: scrubAuditText(String(row.event)),
    actor: row.actor ?? "Deleted account",
    resourceId: row.resource_id,
  }));
}

/**
 * Records a sheet save, at most once per person and sheet every 10 minutes, so autosave does
 * not fill the trail with one entry per keystroke.
 */
export async function recordSheetSave(actorId: string, sheetId: string): Promise<void> {
  const recent = await sql<{ id: string }>(
    `select id from rbac_audit where org_id = $1 and actor_id = $2 and resource_type = 'sheet' and resource_id = $3
       and event = 'sheet_edited' and created_at > now() - interval '10 minutes' limit 1`,
    [orgId(), actorId, sheetId],
  );
  if (!recent[0]) await recordAudit(actorId, "sheet_edited", "success", "sheet", sheetId);
}
