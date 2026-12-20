import { orgId } from "../tenant";
import { on, orgSql, relationReady, type Access, type EstimateRow, type QueryFn } from "./store-core";

/** Who can see or change a saved estimate: owner, org admin, grants, team links and RBAC roles. */

export async function permissionNames(query: QueryFn, actorId: string, estimateId: string): Promise<Set<string>> {
  if (!(await relationReady(query, "rbac_assignments"))) return new Set();
  const teamEstimates = await relationReady(query, "team_estimates");
  const rows = await query<{ permissions: unknown }>(
    `select r.permissions
     from rbac_assignments a
     join rbac_roles r on r.id = a.role_id
     where (a.expires_at is null or a.expires_at > now())
       and a.org_id = ${orgSql()}
       and (
         (a.subject_type = 'user' and a.subject_id = $1)
         or (a.subject_type = 'team' and a.subject_id in (select team_id from team_members where user_id = $1))
       )
       and (
         (a.resource_type = 'workspace' and a.resource_id is null)
         or (a.resource_type = 'estimate' and a.resource_id = $2)
         ${teamEstimates ? "or (a.resource_type = 'team' and a.resource_id in (select team_id from team_estimates where estimate_id = $2))" : ""}
       )`,
    [actorId, estimateId],
  );
  const names = new Set<string>();
  for (const row of rows) {
    const value = row.permissions;
    const list = Array.isArray(value)
      ? value.map(String)
      : typeof value === "string"
        ? value.replace(/^\{|\}$/g, "").split(",").map((item) => item.replace(/^"|"$/g, "").trim()).filter(Boolean)
        : [];
    for (const permission of list) names.add(permission);
  }
  return names;
}

export async function teamEstimateRole(query: QueryFn, actorId: string, estimateId: string): Promise<"editor" | "viewer" | null> {
  if (!(await relationReady(query, "team_estimates"))) return null;
  const rows = await query<{ role: string }>(
    `select tm.role from team_estimates te
     join team_members tm on tm.team_id = te.team_id
     where te.estimate_id = $1 and tm.user_id = $2`,
    [estimateId, actorId],
  );
  if (rows.some((row) => row.role === "owner" || row.role === "editor")) return "editor";
  if (rows.length) return "viewer";
  return null;
}

export const ownerAccess: Access = { role: "owner", versions: "all", canUrl: true, canFile: true, canNegotiated: true };

export async function resolve(query: QueryFn, actorId: string, estimateId: string): Promise<{ row: EstimateRow; access: Access } | null> {
  const rows = await query<EstimateRow>(`select * from saved_estimates where id = $1 and org_id = ${orgSql()}`, [estimateId]);
  const row = rows[0];
  if (!row) return null;
  if (row.owner_id === actorId) return { row, access: ownerAccess };
  const admins = await query<{ role: string }>("select role from memberships where user_id = $1 and org_id = $2", [actorId, orgId()]);
  if (admins[0]?.role === "owner" || admins[0]?.role === "admin") return { row, access: ownerAccess };
  if (row.status === "deleted") return null;
  const grants = await query<{
    role: "viewer" | "editor";
    scope: "version" | "entire";
    pinned_version_number: number | null;
    can_access_url: boolean;
    can_download_file: boolean;
    can_view_negotiated_pricing: boolean;
  }>(
    `select role, scope, pinned_version_number, can_access_url, can_download_file, can_view_negotiated_pricing
     from saved_estimate_grants
     where estimate_id = $1 and revoked_at is null and (expires_at is null or expires_at > now())
       and ((grantee_type = 'user' and grantee_id = $2)
         or (grantee_type = 'team' and grantee_id in (select team_id from team_members where user_id = $2)))`,
    [estimateId, actorId],
  );
  const teamRole = await teamEstimateRole(query, actorId, estimateId);
  const names = await permissionNames(query, actorId, estimateId);
  const rbacEdit = names.has("sheets:edit") || names.has("sheets:delete") || names.has("sheets:share");
  const rbacRead = rbacEdit || names.has("sheets:read") || names.has("sheets:export");
  if (!grants.length && !teamRole && !rbacRead) return null;
  const editor = grants.some((grant) => grant.role === "editor") || teamRole === "editor" || rbacEdit;
  const entire = editor || grants.some((grant) => grant.scope === "entire") || teamRole != null || rbacRead;
  const pins = grants.map((grant) => grant.pinned_version_number).filter((pin): pin is number => pin != null);
  return {
    row,
    access: {
      role: editor ? "editor" : "viewer",
      versions: entire ? "all" : pins.length ? pins : [row.current_version],
      canUrl: grants.some((grant) => on(grant.can_access_url)) || names.has("sheets:view_costing_url"),
      canFile: grants.some((grant) => on(grant.can_download_file)) || names.has("sheets:export"),
      canNegotiated: grants.some((grant) => on(grant.can_view_negotiated_pricing)) || names.has("sheets:view_negotiated_pricing"),
    },
  };
}

export function seesPrices(row: EstimateRow, access: Access): boolean {
  return !row.is_negotiated_pricing || access.canNegotiated;
}

export function seesVersion(access: Access, version: number): boolean {
  return access.versions === "all" || access.versions.includes(version);
}
