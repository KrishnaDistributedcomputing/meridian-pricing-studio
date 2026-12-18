import "server-only";

import { randomUUID } from "node:crypto";
import { sql } from "./db";
import { clearRequestMemo, hasOrg, orgId, requestMemo } from "./tenant";
import {
  COSTING_OWNER_PERMISSIONS,
  PERMISSIONS,
  RESOURCE_TYPES,
  cleanPermissions,
  decidePermission,
  isPermission,
  permissionList,
  roleSlug,
  scrubAuditText,
  type Permission,
  type ResourceType,
  type SubjectType,
} from "./rbac-catalog";

export type PermissionScope = {
  resourceType?: ResourceType;
  resourceId?: string | null;
};

type RoleRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  is_system: boolean | string;
  permissions: unknown;
  created_at: string;
  updated_at: string;
};

export type RoleRecord = {
  id: string;
  slug: string;
  name: string;
  description: string;
  system: boolean;
  permissions: Permission[];
  createdAt: string;
  updatedAt: string;
};

export type AssignmentRecord = {
  id: string;
  roleId: string;
  roleName: string;
  roleSlug: string;
  subjectType: SubjectType;
  subjectId: string;
  subjectLabel: string;
  resourceType: ResourceType;
  resourceId: string | null;
  grantedBy: string | null;
  expiresAt: string | null;
  createdAt: string;
};

export type AuditRecord = {
  at: string;
  event: string;
  outcome: string;
  source: "rbac" | "estimate";
  actorId: string;
  resourceType: string;
  resourceId: string | null;
};

const READ_PERMS = ["sheets:read", "sheets:edit", "sheets:delete", "sheets:share", "sheets:export"] as const;

function flag(value: unknown): boolean {
  return value === true || value === "t" || value === "true";
}

/** Tables are never dropped at runtime, so once a table exists the check is not repeated. */
const readyRelations = new Set<string>();

async function relationReady(name: string): Promise<boolean> {
  if (readyRelations.has(name)) return true;
  const rows = await sql<{ ok: boolean | string | null }>("select to_regclass($1) is not null as ok", [`public.${name}`]);
  const ok = flag(rows[0]?.ok);
  if (ok) readyRelations.add(name);
  return ok;
}

/** Owners and admins of the organization in use hold every permission inside it. */
async function isWorkspaceAdmin(userId: string): Promise<boolean> {
  const org = orgId();
  return requestMemo(`admin:${org}:${userId}`, async () => {
    const rows = await sql<{ role: string }>("select role from memberships where user_id = $1 and org_id = $2", [userId, org]);
    return rows[0]?.role === "owner" || rows[0]?.role === "admin";
  });
}

function addAll(target: Set<string>, permissions: readonly string[]) {
  for (const permission of permissions) target.add(permission);
}

async function sheetResourcePermissions(userId: string, sheetId: string): Promise<Set<string>> {
  const perms = new Set<string>();
  const rows = await sql<{ is_owner: boolean | string; share: string | null; team_edit: boolean | string; team_view: boolean | string }>(
    `select s.owner_id = $1 as is_owner,
            sh.permission as share,
            exists (
              select 1 from team_sheets ts
              join team_members tm on tm.team_id = ts.team_id
              where ts.sheet_id = s.id and tm.user_id = $1 and tm.role in ('owner', 'editor')
            ) as team_edit,
            exists (
              select 1 from team_sheets ts
              join team_members tm on tm.team_id = ts.team_id
              where ts.sheet_id = s.id and tm.user_id = $1 and tm.role = 'viewer'
            ) as team_view
     from sheets s
     left join sheet_shares sh on sh.sheet_id = s.id and sh.user_id = $1
     where s.id = $2 and s.org_id = $3`,
    [userId, sheetId, orgId()],
  );
  const row = rows[0];
  if (!row) return perms;
  if (flag(row.is_owner)) addAll(perms, COSTING_OWNER_PERMISSIONS);
  if (row.share === "edit" || flag(row.team_edit)) addAll(perms, ["sheets:read", "sheets:edit", "sheets:export"]);
  if (row.share === "view" || flag(row.team_view)) addAll(perms, ["sheets:read", "sheets:export"]);
  return perms;
}

async function estimateResourcePermissions(userId: string, estimateId: string): Promise<Set<string>> {
  const perms = new Set<string>();
  const rows = await sql<{ owner_id: string; status: string }>("select owner_id, status from saved_estimates where id = $1 and org_id = $2", [estimateId, orgId()]);
  const row = rows[0];
  if (!row) return perms;
  if (row.owner_id === userId) {
    addAll(perms, COSTING_OWNER_PERMISSIONS);
    return perms;
  }
  if (row.status === "deleted") return perms;
  const grants = await sql<{ role: string; can_access_url: boolean | string; can_download_file: boolean | string; can_view_negotiated_pricing: boolean | string }>(
    `select role, can_access_url, can_download_file, can_view_negotiated_pricing
     from saved_estimate_grants
     where estimate_id = $1 and revoked_at is null and (expires_at is null or expires_at > now())
       and ((grantee_type = 'user' and grantee_id = $2)
         or (grantee_type = 'team' and grantee_id in (select team_id from team_members where user_id = $2)))`,
    [estimateId, userId],
  );
  if (grants.some((grant) => grant.role === "editor")) addAll(perms, ["sheets:read", "sheets:edit"]);
  else if (grants.length) perms.add("sheets:read");
  if (grants.some((grant) => flag(grant.can_download_file))) perms.add("sheets:export");
  if (grants.some((grant) => flag(grant.can_access_url))) perms.add("sheets:view_costing_url");
  if (grants.some((grant) => flag(grant.can_view_negotiated_pricing))) perms.add("sheets:view_negotiated_pricing");
  if (await relationReady("team_estimates")) {
    const teams = await sql<{ role: string }>(
      `select tm.role
       from team_estimates te
       join team_members tm on tm.team_id = te.team_id
       where te.estimate_id = $1 and tm.user_id = $2`,
      [estimateId, userId],
    );
    if (teams.some((team) => team.role === "owner" || team.role === "editor")) addAll(perms, ["sheets:read", "sheets:edit"]);
    else if (teams.length) perms.add("sheets:read");
  }
  return perms;
}

async function teamResourcePermissions(userId: string, teamId: string): Promise<Set<string>> {
  const perms = new Set<string>();
  const rows = await sql<{ role: string }>(
    "select tm.role from team_members tm join teams t on t.id = tm.team_id where tm.team_id = $1 and tm.user_id = $2 and t.org_id = $3",
    [teamId, userId, orgId()],
  );
  if (rows[0]?.role === "owner") perms.add("teams:manage");
  return perms;
}

async function resourcePermissions(userId: string, scope: PermissionScope): Promise<Set<string>> {
  if (!scope.resourceId) return new Set();
  if (scope.resourceType === "sheet") return sheetResourcePermissions(userId, scope.resourceId);
  if (scope.resourceType === "estimate") return estimateResourcePermissions(userId, scope.resourceId);
  if (scope.resourceType === "team") return teamResourcePermissions(userId, scope.resourceId);
  return new Set();
}

async function matchedAssignmentPermissions(userId: string, scope: PermissionScope): Promise<{ permissions: Set<string>; any: boolean } | null> {
  if (!(await relationReady("rbac_assignments"))) return null;
  const parts = ["(a.resource_type = 'workspace' and a.resource_id is null)"];
  const params: unknown[] = [userId];
  const onResource = Boolean(scope.resourceType && scope.resourceType !== "workspace" && scope.resourceId && RESOURCE_TYPES.includes(scope.resourceType));
  if (onResource) {
    params.push(scope.resourceId, scope.resourceType);
    parts.push(`(a.resource_type = $${params.length} and a.resource_id = $2)`);
    if (scope.resourceType === "sheet") {
      parts.push("(a.resource_type = 'team' and a.resource_id in (select team_id from team_sheets where sheet_id = $2))");
    }
    if (scope.resourceType === "estimate" && (await relationReady("team_estimates"))) {
      parts.push("(a.resource_type = 'team' and a.resource_id in (select team_id from team_estimates where estimate_id = $2))");
    }
  }
  const org = orgId();
  // One read returns every live assignment of the user: "any" counts them all, the permissions
  // come only from those that match the scope. Workspace-level results are shared for the request.
  const load = async () => {
    const rows = await sql<{ permissions: unknown; matched: boolean | string }>(
      `select r.permissions, (${parts.join(" or ")}) as matched
       from rbac_assignments a
       join rbac_roles r on r.id = a.role_id
       where (a.expires_at is null or a.expires_at > now())
         and a.org_id = $${params.length + 1}
         and (
           (a.subject_type = 'user' and a.subject_id = $1)
           or (a.subject_type = 'team' and a.subject_id in (select team_id from team_members where user_id = $1))
         )`,
      [...params, org],
    );
    const permissions = new Set<string>();
    for (const row of rows) {
      if (!flag(row.matched)) continue;
      for (const permission of permissionList(row.permissions)) permissions.add(permission);
    }
    return { permissions, any: rows.length > 0 };
  };
  return onResource ? load() : requestMemo(`assign:${org}:${userId}`, load);
}

export async function checkPermission(userId: string, permission: string, scope: PermissionScope = {}): Promise<boolean> {
  const resourceType = scope.resourceType ?? "workspace";
  const [admin, resource, assigned] = await Promise.all([
    isWorkspaceAdmin(userId),
    resourcePermissions(userId, { ...scope, resourceType }),
    matchedAssignmentPermissions(userId, { ...scope, resourceType }),
  ]);
  return decidePermission({
    isAdmin: admin,
    resourcePermissions: [...resource],
    matchedAssignmentPermissions: assigned ? [...assigned.permissions] : [],
    hasAnyAssignment: assigned?.any ?? false,
    permission,
    resourceType,
  });
}

export async function assignmentGrants(userId: string, permission: string, scope: PermissionScope = {}): Promise<boolean> {
  if (await isWorkspaceAdmin(userId)) return true;
  const assigned = await matchedAssignmentPermissions(userId, scope);
  return Boolean(assigned?.permissions.has(permission));
}

export async function sheetRbacPredicates(userParam: string, orgParam: string): Promise<{ edit: string; read: string } | null> {
  if (!(await relationReady("rbac_assignments"))) return null;
  const subject = `(
    (a.subject_type = 'user' and a.subject_id = ${userParam})
    or (a.subject_type = 'team' and a.subject_id in (select team_id from team_members where user_id = ${userParam}))
  )`;
  const target = `(
    a.resource_type = 'workspace'
    or (a.resource_type = 'sheet' and a.resource_id = s.id)
    or (a.resource_type = 'team' and a.resource_id in (select team_id from team_sheets ts_rbac where ts_rbac.sheet_id = s.id))
  )`;
  const exists = (predicate: string) => `exists (
    select 1 from rbac_assignments a
    join rbac_roles r on r.id = a.role_id
    where (a.expires_at is null or a.expires_at > now())
      and a.org_id = ${orgParam}
      and (${predicate})
      and ${subject}
      and ${target}
  )`;
  const anySheet = READ_PERMS.map((permission) => `'${permission}' = any(r.permissions)`).join(" or ");
  return {
    edit: exists(`'sheets:edit' = any(r.permissions) or 'sheets:delete' = any(r.permissions)`),
    read: exists(anySheet),
  };
}

function roleRecord(row: RoleRow): RoleRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    system: flag(row.is_system),
    permissions: permissionList(row.permissions).filter(isPermission),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listRoles(): Promise<RoleRecord[]> {
  const rows = await sql<RoleRow>(
    "select id, slug, name, description, is_system, permissions, created_at, updated_at from rbac_roles where org_id is null or org_id = $1 order by is_system desc, name",
    [orgId()],
  );
  return rows.map(roleRecord);
}

export async function createRole(
  actorId: string,
  input: { name?: string; description?: string; permissions?: unknown },
): Promise<{ ok: true; role: RoleRecord } | { ok: false; error: string; status: number }> {
  clearRequestMemo();
  if (!(await checkPermission(actorId, "admin:manage_rbac", { resourceType: "workspace" }))) {
    return { ok: false, error: "You do not have permission to manage roles.", status: 403 };
  }
  const name = (input.name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  const description = (input.description ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 400);
  const permissions = cleanPermissions(input.permissions);
  const slug = roleSlug(name);
  if (name.length < 2 || !slug) return { ok: false, error: "Give the role a name.", status: 400 };
  if (!permissions?.length) return { ok: false, error: "Choose at least one permission.", status: 400 };
  const id = randomUUID();
  try {
    await sql(
      `insert into rbac_roles (id, slug, name, description, is_system, permissions, org_id) values ($1, $2, $3, $4, false, $5::text[], $6)`,
      [id, slug, name, description, permissions, orgId()],
    );
  } catch {
    return { ok: false, error: "A role with that name already exists.", status: 400 };
  }
  await recordAudit(actorId, "role_created", "success", "role", id);
  const roles = await sql<RoleRow>("select id, slug, name, description, is_system, permissions, created_at, updated_at from rbac_roles where id = $1", [id]);
  return { ok: true, role: roleRecord(roles[0]) };
}

export async function updateRole(
  actorId: string,
  roleId: string,
  input: { name?: string; description?: string; permissions?: unknown },
): Promise<{ ok: true; role: RoleRecord } | { ok: false; error: string; status: number }> {
  clearRequestMemo();
  if (!(await checkPermission(actorId, "admin:manage_rbac", { resourceType: "workspace" }))) {
    return { ok: false, error: "You do not have permission to manage roles.", status: 403 };
  }
  const current = await sql<RoleRow>(
    "select id, slug, name, description, is_system, permissions, created_at, updated_at from rbac_roles where id = $1 and (org_id is null or org_id = $2)",
    [roleId, orgId()],
  );
  if (!current[0]) return { ok: false, error: "That role is no longer available.", status: 404 };
  if (flag(current[0].is_system)) return { ok: false, error: "Built-in roles stay as they are.", status: 400 };
  const name = (input.name ?? current[0].name).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  const description = (input.description ?? current[0].description).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 400);
  const permissions = cleanPermissions(input.permissions ?? permissionList(current[0].permissions));
  const slug = roleSlug(name);
  if (name.length < 2 || !slug) return { ok: false, error: "Give the role a name.", status: 400 };
  if (!permissions?.length) return { ok: false, error: "Choose at least one permission.", status: 400 };
  try {
    await sql(
      `update rbac_roles set slug = $2, name = $3, description = $4, permissions = $5::text[], updated_at = now() where id = $1 and is_system = false and org_id = $6`,
      [roleId, slug, name, description, permissions, orgId()],
    );
  } catch {
    return { ok: false, error: "A role with that name already exists.", status: 400 };
  }
  await recordAudit(actorId, "role_updated", "success", "role", roleId);
  const roles = await sql<RoleRow>("select id, slug, name, description, is_system, permissions, created_at, updated_at from rbac_roles where id = $1", [roleId]);
  return { ok: true, role: roleRecord(roles[0]) };
}

export async function deleteRole(actorId: string, roleId: string): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  clearRequestMemo();
  if (!(await checkPermission(actorId, "admin:manage_rbac", { resourceType: "workspace" }))) {
    return { ok: false, error: "You do not have permission to manage roles.", status: 403 };
  }
  const current = await sql<{ is_system: boolean | string }>("select is_system from rbac_roles where id = $1 and (org_id is null or org_id = $2)", [roleId, orgId()]);
  if (!current[0]) return { ok: false, error: "That role is no longer available.", status: 404 };
  if (flag(current[0].is_system)) return { ok: false, error: "Built-in roles stay in the catalog.", status: 400 };
  await sql("delete from rbac_roles where id = $1 and is_system = false and org_id = $2", [roleId, orgId()]);
  await recordAudit(actorId, "role_deleted", "success", "role", roleId);
  return { ok: true };
}

export async function listAssignments(): Promise<AssignmentRecord[]> {
  const rows = await sql<{
    id: string;
    role_id: string;
    role_name: string;
    role_slug: string;
    subject_type: SubjectType;
    subject_id: string;
    subject_label: string | null;
    resource_type: ResourceType;
    resource_id: string | null;
    granted_by: string | null;
    expires_at: string | null;
    created_at: string;
  }>(
    `select a.id, a.role_id, r.name as role_name, r.slug as role_slug, a.subject_type, a.subject_id,
            case when a.subject_type = 'user' then u.username else t.name end as subject_label,
            a.resource_type, a.resource_id, a.granted_by, a.expires_at, a.created_at
     from rbac_assignments a
     join rbac_roles r on r.id = a.role_id
     left join users u on a.subject_type = 'user' and u.id = a.subject_id
     left join teams t on a.subject_type = 'team' and t.id = a.subject_id
     where a.org_id = $1
     order by a.created_at desc
     limit 300`,
    [orgId()],
  );
  return rows.map((row) => ({
    id: row.id,
    roleId: row.role_id,
    roleName: row.role_name,
    roleSlug: row.role_slug,
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    subjectLabel: row.subject_label || row.subject_id,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    grantedBy: row.granted_by,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export async function createAssignment(
  actorId: string,
  input: {
    roleId?: string;
    subjectType?: string;
    username?: string;
    subjectId?: string;
    resourceType?: string;
    resourceId?: string | null;
    expiresAt?: string | null;
  },
): Promise<{ ok: true; assignment: AssignmentRecord } | { ok: false; error: string; status: number }> {
  clearRequestMemo();
  if (!(await checkPermission(actorId, "admin:manage_rbac", { resourceType: "workspace" }))) {
    return { ok: false, error: "You do not have permission to manage roles.", status: 403 };
  }
  const roleId = (input.roleId ?? "").trim();
  const roles = await sql("select id from rbac_roles where id = $1 and (org_id is null or org_id = $2)", [roleId, orgId()]);
  if (!roles[0]) return { ok: false, error: "Choose a role.", status: 400 };
  const subjectType = input.subjectType === "team" ? "team" : input.subjectType === "user" ? "user" : "";
  if (!subjectType) return { ok: false, error: "Choose a user or a team.", status: 400 };
  let subjectId = (input.subjectId ?? "").trim();
  if (subjectType === "user") {
    const username = (input.username ?? "").trim().toLowerCase();
    const users = await sql<{ id: string }>(
      "select u.id from users u join memberships m on m.user_id = u.id and m.org_id = $2 where u.username = $1",
      [username, orgId()],
    );
    if (!users[0]) return { ok: false, error: "No one in this organization uses that username.", status: 404 };
    subjectId = users[0].id;
  } else {
    const teams = await sql("select id from teams where id = $1 and org_id = $2", [subjectId, orgId()]);
    if (!teams[0]) return { ok: false, error: "Choose a team.", status: 400 };
  }
  const resourceType = RESOURCE_TYPES.find((item) => item === input.resourceType);
  if (!resourceType) return { ok: false, error: "Choose where this role applies.", status: 400 };
  const resourceId = resourceType === "workspace" ? null : (input.resourceId ?? "").trim();
  if (resourceType !== "workspace" && !resourceId) return { ok: false, error: "Choose the team, costing sheet, or saved estimate.", status: 400 };
  if (resourceId && !(await resourceExists(resourceType, resourceId))) {
    return { ok: false, error: "That resource is not available.", status: 404 };
  }
  let expiresAt: string | null = null;
  if (input.expiresAt) {
    const date = new Date(input.expiresAt);
    if (Number.isNaN(date.getTime())) return { ok: false, error: "Enter a valid expiry.", status: 400 };
    expiresAt = date.toISOString();
  }
  const id = randomUUID();
  await sql(
    `insert into rbac_assignments (id, role_id, subject_type, subject_id, resource_type, resource_id, granted_by, expires_at, org_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, roleId, subjectType, subjectId, resourceType, resourceId, actorId, expiresAt, orgId()],
  );
  await recordAudit(actorId, "assignment_created", "success", resourceType, resourceId);
  const assignments = await listAssignments();
  const assignment = assignments.find((item) => item.id === id);
  if (!assignment) return { ok: false, error: "The assignment could not be saved.", status: 500 };
  return { ok: true, assignment };
}

async function resourceExists(resourceType: ResourceType, resourceId: string): Promise<boolean> {
  const table = resourceType === "team" ? "teams" : resourceType === "sheet" ? "sheets" : resourceType === "estimate" ? "saved_estimates" : "";
  if (!table) return false;
  const rows = await sql(`select id from ${table} where id = $1 and org_id = $2`, [resourceId, orgId()]);
  return Boolean(rows[0]);
}

export async function deleteAssignment(actorId: string, assignmentId: string): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  clearRequestMemo();
  if (!(await checkPermission(actorId, "admin:manage_rbac", { resourceType: "workspace" }))) {
    return { ok: false, error: "You do not have permission to manage roles.", status: 403 };
  }
  const removed = await sql<{ resource_type: string; resource_id: string | null }>(
    "delete from rbac_assignments where id = $1 and org_id = $2 returning resource_type, resource_id",
    [assignmentId, orgId()],
  );
  if (!removed[0]) return { ok: false, error: "That assignment is already gone.", status: 404 };
  await recordAudit(actorId, "assignment_revoked", "success", removed[0].resource_type, removed[0].resource_id);
  return { ok: true };
}

export async function recordAudit(
  actorId: string,
  event: string,
  outcome: string,
  resourceType?: string | null,
  resourceId?: string | null,
): Promise<void> {
  if (!(await relationReady("rbac_audit"))) return;
  const safeEvent = scrubAuditText(event);
  const safeOutcome = scrubAuditText(outcome);
  await sql(
    `insert into rbac_audit (id, actor_id, event, outcome, resource_type, resource_id, org_id) values ($1, $2, $3, $4, $5, $6, $7)`,
    [randomUUID(), actorId, safeEvent === "redacted" ? "redacted" : safeEvent, safeOutcome === "redacted" ? "redacted" : safeOutcome, resourceType ?? null, resourceId ?? null, hasOrg() ? orgId() : null],
  );
}

export async function listAudit(actorId: string): Promise<{ ok: true; events: AuditRecord[] } | { ok: false; error: string; status: number }> {
  const allowed = (await checkPermission(actorId, "admin:view_audit", { resourceType: "workspace" }))
    || (await checkPermission(actorId, "admin:manage_rbac", { resourceType: "workspace" }));
  if (!allowed) return { ok: false, error: "You do not have permission to view the audit log.", status: 403 };
  const rows = await sql<{ at: string; event: string; outcome: string; source: "rbac" | "estimate"; actor_id: string | null; resource_type: string | null; resource_id: string | null }>(
    `select * from (
       select created_at as at, event, outcome, 'rbac' as source, actor_id, resource_type, resource_id from rbac_audit where org_id = $1
       union all
       select a.created_at as at, a.event, a.outcome, 'estimate' as source, a.actor_id, 'estimate' as resource_type, a.estimate_id as resource_id
       from saved_estimate_audit a join saved_estimates e on e.id = a.estimate_id
       where e.org_id = $1
     ) events
     order by at desc
     limit 200`,
    [orgId()],
  );
  return {
    ok: true,
    events: rows.map((row) => ({
      at: new Date(row.at).toISOString(),
      event: scrubAuditText(String(row.event)),
      outcome: scrubAuditText(String(row.outcome)),
      source: row.source,
      actorId: row.actor_id ?? "",
      resourceType: row.resource_type ?? "",
      resourceId: row.resource_id,
    })),
  };
}

