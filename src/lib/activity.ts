import "server-only";

import { randomBytes } from "node:crypto";
import type { SessionUser } from "./auth";
import { sql } from "./db";
import { orgId } from "./tenant";
import { checkPermission } from "./rbac";
import { listSheets } from "./sheets";
import { listTeams } from "./teams";
import { listEstimates } from "./estimates/store";
import { appDb } from "./estimates/app-db";
import { titleCaseName } from "./account-policy";
import {
  activitySentence,
  cleanSubject,
  describeChange,
  subjectFrom,
  type ActivityScope,
  type ApiFamily,
  type ChangeInfo,
} from "./activity-core";

/** Edits of one thing by one person inside this window fold into a single line. */
const FOLD_MINUTES = 15;
/** The trail is short on purpose. */
export const TRAIL_LENGTH = 6;
const BODY_LIMIT = 64 * 1024;

export type ActivityItem = {
  id: string;
  at: string;
  actor: string;
  self: boolean;
  action: string;
  subject: string;
  area: string;
  href: string | null;
};

let ready: boolean | null = null;
async function tableReady(): Promise<boolean> {
  if (ready) return true;
  const rows = await sql<{ ok: boolean | string | null }>("select to_regclass('public.activity_log') is not null as ok");
  const ok = rows[0]?.ok === true || rows[0]?.ok === "t" || rows[0]?.ok === "true";
  if (ok) ready = true;
  return ok;
}

async function jsonBody(source: Request | Response): Promise<unknown> {
  const type = source.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) return null;
  const length = Number(source.headers.get("content-length") ?? "0");
  if (length > BODY_LIMIT) return null;
  try {
    const text = await source.clone().text();
    return text.length > BODY_LIMIT ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Wraps a route handler: after a successful change, adds a line to the organization's trail.
 * Recording never fails the request; a problem is logged and the response goes out unchanged.
 */
export async function withActivity(
  family: ApiFamily,
  request: Request,
  path: string[],
  user: SessionUser | null,
  handler: () => Promise<Response>,
): Promise<Response> {
  const info = user?.orgId ? describeChange(family, request.method, path) : null;
  // Read the request's JSON before the handler consumes it, in case the answer names nothing.
  const requestBody = info ? jsonBody(request) : null;
  const response = await handler();
  if (!info || !user?.orgId || response.status < 200 || response.status >= 300) return response;
  try {
    const payload = await jsonBody(response);
    // A successful mapping response only asks the user to choose columns.
    if (family === "estimates" && (path[1] === "versions" || path.length === 0) &&
        (!payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true)) return response;
    const fromResponse = subjectFrom(payload);
    const resourceId = info.resourceId || fromResponse.id;
    // With a record to point at, its stored name is the truth; typed names are a last resort.
    const subject = info.area === "account" ? "" : fromResponse.subject || (resourceId ? "" : requestSubject(info, await requestBody));
    await recordActivity(user.orgId, user.id, { ...info, resourceId }, subject);
  } catch (error) {
    console.error("activity:", error instanceof Error ? error.message : error);
  }
  return response;
}

/** Names typed in the request, for changes whose answer is a bare { ok: true }. */
function requestSubject(info: ChangeInfo, body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const record = body as Record<string, unknown>;
  // Never copy an invitee's email address or a password into the trail.
  if (info.resourceType === "invite" || info.area === "account") return "";
  for (const key of ["name", "title", "displayName", "username", "subject"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return cleanSubject(key === "displayName" ? titleCaseName(value) : value);
  }
  return "";
}

const NAME_SQL: Record<string, string> = {
  sheet: "select name from sheets where id = $1 and org_id = $2",
  estimate: "select name from saved_estimates where id = $1 and org_id = $2",
  customer: "select name from customers where id = $1 and org_id = $2",
  team: "select name from teams where id = $1 and org_id = $2",
  capacity: "select title as name from capacity_requests where id = $1 and org_id = $2",
  member: "select coalesce(nullif(display_name, ''), username) as name from users where id = $1 and $2 <> ''",
};

export async function recordActivity(org: string, actorId: string, info: ChangeInfo, subject: string): Promise<void> {
  if (!(await tableReady())) return;
  let name = cleanSubject(subject);
  if (!name && info.resourceId) {
    const query = NAME_SQL[info.resourceType];
    const found = query ? await sql<{ name: string }>(query, [info.resourceId, org]).catch(() => []) : [];
    name = cleanSubject(found[0]?.name ?? "");
    if (info.resourceType === "member") name = titleCaseName(name);
    if (!name) {
      // Deleted already: reuse the name an earlier line gave it.
      const earlier = await sql<{ subject: string }>(
        `select subject from activity_log where org_id = $1 and resource_type = $2 and resource_id = $3 and subject <> ''
         order by created_at desc limit 1`,
        [org, info.resourceType, info.resourceId],
      );
      name = earlier[0]?.subject ?? "";
    }
  }
  if (info.resourceId) {
    const folded = await sql<{ id: string }>(
      `update activity_log set created_at = now(), subject = case when $6 <> '' then $6 else subject end
       where id = (
         select id from activity_log
         where org_id = $1 and actor_id = $2 and action = $3 and resource_type = $4 and resource_id = $5
           and created_at > now() - interval '${FOLD_MINUTES} minutes'
         order by created_at desc limit 1
       )
       returning id`,
      [org, actorId, info.action, info.resourceType, info.resourceId, name],
    );
    if (folded.length) return;
  }
  await sql(
    `insert into activity_log (id, org_id, actor_id, area, action, resource_type, resource_id, subject)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [`act_${randomBytes(12).toString("hex")}`, org, actorId, info.area, info.action, info.resourceType, info.resourceId, name],
  );
}

type Row = {
  id: string;
  created_at: string | Date;
  actor_id: string | null;
  actor_name: string | null;
  area: string;
  action: string;
  resource_type: string;
  resource_id: string;
  subject: string;
};

function hrefFor(row: Row): string | null {
  if (!row.resource_id) return null;
  if (row.resource_type === "sheet" && !row.action.startsWith("deleted")) return `/s/${encodeURIComponent(row.resource_id)}`;
  if (row.resource_type === "estimate" && !row.action.startsWith("deleted")) return `/estimates/${encodeURIComponent(row.resource_id)}`;
  return null;
}

/**
 * The latest lines for one page. A line about something the viewer cannot open is left out,
 * so the trail never reveals a private sheet, estimate or team by name.
 */
export async function listActivity(user: SessionUser, scope: ActivityScope, length = TRAIL_LENGTH): Promise<ActivityItem[]> {
  if (!(await tableReady())) return [];
  const org = orgId();
  const params: unknown[] = [org];
  let where = "a.org_id = $1";
  if (scope.kind === "area") {
    params.push(scope.area);
    where += ` and a.area = $${params.length}`;
  } else if (scope.kind === "resource") {
    params.push(scope.resourceType, scope.resourceId);
    where += ` and a.resource_type = $${params.length - 1} and a.resource_id = $${params.length}`;
  }
  const rows = await sql<Row>(
    `select a.id, a.created_at, a.actor_id, coalesce(nullif(u.display_name, ''), u.username) as actor_name,
            a.area, a.action, a.resource_type, a.resource_id, a.subject
     from activity_log a left join users u on u.id = a.actor_id
     where ${where}
     order by a.created_at desc
     limit ${Math.max(60, length * 3)}`,
    params,
  );
  const visible = await visibility(user, rows);
  return rows
    .filter(visible)
    .slice(0, length)
    .map((row) => {
      const sentence = activitySentence(row.action, row.subject, row.resource_type);
      return {
        id: row.id,
        at: new Date(row.created_at).toISOString(),
        actor: row.actor_id === user.id ? "You" : row.actor_name ? titleCaseName(row.actor_name) : "A former member",
        self: row.actor_id === user.id,
        action: sentence.action,
        subject: sentence.subject,
        area: row.area,
        href: hrefFor(row),
      };
    });
}

async function visibility(user: SessionUser, rows: Row[]): Promise<(row: Row) => boolean> {
  const orgAdmin = user.orgRole === "owner" || user.orgRole === "admin";
  const needs = new Set(rows.map((row) => (row.actor_id === user.id ? "" : row.area)));
  const [audit, feedback, sheets, estimates, teams] = await Promise.all([
    needs.has("admin") ? checkPermission(user.id, "admin:view_audit", { resourceType: "workspace" }) : false,
    needs.has("feedback") ? checkPermission(user.id, "feedback:manage", { resourceType: "workspace" }) : false,
    needs.has("sheets") && !orgAdmin ? listSheets(user.id).then((list) => new Set(list.map((sheet) => sheet.id))) : new Set<string>(),
    needs.has("estimates") && !orgAdmin
      ? listEstimates(appDb(), user.id, { tab: "all" }).then((list) => new Set((list as { id: string }[]).map((estimate) => estimate.id)))
      : new Set<string>(),
    needs.has("teams") && !orgAdmin ? listTeams(user.id).then((list) => new Set(list.map((team) => team.id))) : new Set<string>(),
  ]);
  return (row) => {
    if (row.actor_id === user.id) return true;
    switch (row.area) {
      case "account":
        return false;
      case "admin":
        return audit;
      case "feedback":
        return feedback;
      case "sheets":
        return orgAdmin || (Boolean(row.resource_id) && sheets.has(row.resource_id));
      case "estimates":
        return orgAdmin || (Boolean(row.resource_id) && estimates.has(row.resource_id));
      case "teams":
        return orgAdmin || (Boolean(row.resource_id) && teams.has(row.resource_id));
      default:
        return true;
    }
  };
}
