import "server-only";

import { randomBytes } from "node:crypto";
import type { SessionUser } from "./auth";
import { sql } from "./db";
import { orgId } from "./tenant";

export type TeamRole = "owner" | "editor" | "viewer";

export type TeamRecord = {
  id: string;
  name: string;
  description: string;
  myRole: TeamRole;
  createdAt: string;
  members: { userId: string; username: string; role: TeamRole }[];
  sheets: { id: string; name: string }[];
  estimates: { id: string; name: string }[];
};

const ROLES = new Set<TeamRole>(["owner", "editor", "viewer"]);

export async function listTeams(userId: string): Promise<TeamRecord[]> {
  const teams = await sql<{ id: string; name: string; description: string; created_at: string; my_role: TeamRole }>(
    `select t.id, t.name, t.description, t.created_at, me.role as my_role
     from teams t
     join team_members me on me.team_id = t.id and me.user_id = $1
     where t.org_id = $2
     order by t.name`,
    [userId, orgId()],
  );
  if (!teams.length) return [];
  const members = await sql<{ team_id: string; user_id: string; username: string; role: TeamRole }>(
    `select tm.team_id, u.id as user_id, u.username, tm.role
     from team_members tm
     join users u on u.id = tm.user_id
     where tm.team_id in (select tm2.team_id from team_members tm2 join teams t2 on t2.id = tm2.team_id where tm2.user_id = $1 and t2.org_id = $2)
     order by u.username`,
    [userId, orgId()],
  );
  const sheets = await sql<{ team_id: string; id: string; name: string }>(
    `select ts.team_id, s.id, s.name
     from team_sheets ts
     join sheets s on s.id = ts.sheet_id
     where ts.team_id in (select tm2.team_id from team_members tm2 join teams t2 on t2.id = tm2.team_id where tm2.user_id = $1 and t2.org_id = $2)
     order by s.name`,
    [userId, orgId()],
  );
  const estimates = await sql<{ team_id: string; id: string; name: string }>(
    `select te.team_id, e.id, e.name
     from team_estimates te
     join saved_estimates e on e.id = te.estimate_id
     where te.team_id in (select tm2.team_id from team_members tm2 join teams t2 on t2.id = tm2.team_id where tm2.user_id = $1 and t2.org_id = $2)
     order by e.name`,
    [userId, orgId()],
  );
  return teams.map((team) => ({
    id: team.id,
    name: team.name,
    description: team.description,
    myRole: team.my_role,
    createdAt: new Date(team.created_at).toISOString(),
    members: members.filter((member) => member.team_id === team.id).map((member) => ({
      userId: member.user_id,
      username: member.username,
      role: member.role,
    })),
    sheets: sheets.filter((sheet) => sheet.team_id === team.id).map((sheet) => ({ id: sheet.id, name: sheet.name })),
    estimates: estimates.filter((estimate) => estimate.team_id === team.id).map((estimate) => ({ id: estimate.id, name: estimate.name })),
  }));
}

export async function createTeam(user: SessionUser, nameRaw: string, descriptionRaw: string): Promise<{ ok: true; team: TeamRecord } | { ok: false; error: string }> {
  const name = cleanName(nameRaw);
  if (name.length < 2) return { ok: false, error: "Give the team a name of at least 2 characters." };
  const description = cleanText(descriptionRaw, 500);
  const id = randomBytes(16).toString("hex");
  await sql(
    `with created as (
       insert into teams (id, name, description, created_by, org_id) values ($1, $2, $3, $4, $5) returning id
     )
     insert into team_members (team_id, user_id, role)
     select id, $4, 'owner' from created`,
    [id, name, description, user.id, orgId()],
  );
  const teams = await listTeams(user.id);
  const team = teams.find((item) => item.id === id);
  if (!team) return { ok: false, error: "The team could not be created." };
  return { ok: true, team };
}

export async function addTeamMember(actorId: string, teamId: string, loginRaw: string, roleRaw: string, force = false): Promise<{ ok: true } | { ok: false; error: string }> {
  const role = roleOf(roleRaw);
  if (!role) return { ok: false, error: "Choose owner, editor, or viewer." };
  const actor = await membership(teamId, actorId);
  if (actor !== "owner" && !force) return { ok: false, error: "Only a team owner can add members." };
  if (force && !actor && !(await teamExists(teamId))) return { ok: false, error: "That team is not available." };
  const login = loginRaw.trim().toLowerCase();
  if (!login) return { ok: false, error: "Enter a username or email." };
  // Teams only hold people from their own organization.
  const inOrg = "join memberships m on m.user_id = u.id and m.org_id = $2";
  const users = login.includes("@")
    ? await sql<{ id: string }>(`select u.id from users u ${inOrg} where u.email = $1 and u.email <> ''`, [login, orgId()])
    : await sql<{ id: string }>(`select u.id from users u ${inOrg} where u.username = $1`, [login, orgId()]);
  if (users.length !== 1) {
    return { ok: false, error: users.length > 1 ? "That email matches more than one account. Use the username." : "No one in this organization uses that username or email." };
  }
  await sql(
    `insert into team_members (team_id, user_id, role) values ($1, $2, $3)
     on conflict (team_id, user_id) do update set role = excluded.role`,
    [teamId, users[0].id, role],
  );
  return { ok: true };
}

export async function removeTeamMember(actorId: string, teamId: string, memberId: string, force = false): Promise<{ ok: true } | { ok: false; error: string }> {
  const actor = await membership(teamId, actorId);
  if (actor !== "owner" && !force) return { ok: false, error: "Only a team owner can remove members." };
  if (force && !actor && !(await teamExists(teamId))) return { ok: false, error: "That team is not available." };
  const owners = await sql<{ user_id: string }>("select user_id from team_members where team_id = $1 and role = 'owner'", [teamId]);
  if (owners.length === 1 && owners[0].user_id === memberId) {
    return { ok: false, error: "Keep at least one owner on the team." };
  }
  await sql("delete from team_members where team_id = $1 and user_id = $2", [teamId, memberId]);
  return { ok: true };
}

export async function attachTeamSheet(actorId: string, teamId: string, sheetId: string, force = false): Promise<{ ok: true } | { ok: false; error: string }> {
  const actor = await membership(teamId, actorId);
  if (actor !== "owner" && actor !== "editor" && !force) return { ok: false, error: "Only an owner or editor can attach a pricing sheet." };
  if (force && !actor && !(await teamExists(teamId))) return { ok: false, error: "That team is not available." };
  const owned = await sql("select id from sheets where id = $1 and owner_id = $2 and org_id = $3", [sheetId, actorId, orgId()]);
  if (!owned[0] && !force) return { ok: false, error: "You can attach pricing sheets you own." };
  if (!owned[0]) {
    const exists = await sql("select id from sheets where id = $1 and org_id = $2", [sheetId, orgId()]);
    if (!exists[0]) return { ok: false, error: "That pricing sheet is not available." };
  }
  await sql(
    `insert into team_sheets (team_id, sheet_id, added_by) values ($1, $2, $3)
     on conflict (team_id, sheet_id) do nothing`,
    [teamId, sheetId, actorId],
  );
  return { ok: true };
}

export async function deleteTeam(actorId: string, teamId: string, force = false): Promise<{ ok: true } | { ok: false; error: string }> {
  const actor = await membership(teamId, actorId);
  if (actor !== "owner" && !force) return { ok: false, error: "Only a team owner can delete the team." };
  await sql(
    `update saved_estimate_grants set revoked_at = now()
     where grantee_type = 'team' and grantee_id = $1 and revoked_at is null`,
    [teamId],
  );
  if (!(await teamExists(teamId))) return { ok: false, error: "That team is already gone." };
  const removed = await sql("delete from teams where id = $1 and org_id = $2 returning id", [teamId, orgId()]);
  if (!removed[0]) return { ok: false, error: "That team is already gone." };
  return { ok: true };
}

export async function detachTeamSheet(actorId: string, teamId: string, sheetId: string, force = false): Promise<{ ok: true } | { ok: false; error: string }> {
  const actor = await membership(teamId, actorId);
  const owned = await sql("select id from sheets where id = $1 and owner_id = $2 and org_id = $3", [sheetId, actorId, orgId()]);
  if (!force && actor !== "owner" && actor !== "editor" && !owned[0]) {
    return { ok: false, error: "Only an owner, an editor, or the sheet owner can detach it." };
  }
  if (!force && !actor && !owned[0]) return { ok: false, error: "That team is not available." };
  if (!(await teamExists(teamId))) return { ok: false, error: "That team is not available." };
  await sql("delete from team_sheets where team_id = $1 and sheet_id = $2", [teamId, sheetId]);
  return { ok: true };
}

export async function attachTeamEstimate(actorId: string, teamId: string, estimateId: string, force = false): Promise<{ ok: true } | { ok: false; error: string }> {
  const actor = await membership(teamId, actorId);
  if (actor !== "owner" && actor !== "editor" && !force) return { ok: false, error: "Only an owner or editor can attach a saved estimate." };
  if (force && !actor && !(await teamExists(teamId))) return { ok: false, error: "That team is not available." };
  const owned = await sql("select id from saved_estimates where id = $1 and owner_id = $2 and status <> 'deleted' and org_id = $3", [estimateId, actorId, orgId()]);
  if (!owned[0] && !force) return { ok: false, error: "You can attach saved estimates you own." };
  if (!owned[0]) {
    const exists = await sql("select id from saved_estimates where id = $1 and status <> 'deleted' and org_id = $2", [estimateId, orgId()]);
    if (!exists[0]) return { ok: false, error: "That saved estimate is not available." };
  }
  await sql(
    `insert into team_estimates (team_id, estimate_id, added_by) values ($1, $2, $3)
     on conflict (team_id, estimate_id) do nothing`,
    [teamId, estimateId, actorId],
  );
  return { ok: true };
}

export async function detachTeamEstimate(actorId: string, teamId: string, estimateId: string, force = false): Promise<{ ok: true } | { ok: false; error: string }> {
  const actor = await membership(teamId, actorId);
  const owned = await sql("select id from saved_estimates where id = $1 and owner_id = $2 and org_id = $3", [estimateId, actorId, orgId()]);
  if (!force && actor !== "owner" && actor !== "editor" && !owned[0]) {
    return { ok: false, error: "Only an owner, an editor, or the estimate owner can detach it." };
  }
  if (!(await teamExists(teamId))) return { ok: false, error: "That team is not available." };
  await sql("delete from team_estimates where team_id = $1 and estimate_id = $2", [teamId, estimateId]);
  return { ok: true };
}

async function teamExists(teamId: string): Promise<boolean> {
  const rows = await sql("select id from teams where id = $1 and org_id = $2", [teamId, orgId()]);
  return Boolean(rows[0]);
}

function cleanName(value: string): string {
  return cleanText(value, 80);
}

function cleanText(value: string, max: number): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

function roleOf(value: string): TeamRole | null {
  return ROLES.has(value as TeamRole) ? (value as TeamRole) : null;
}

async function membership(teamId: string, userId: string): Promise<TeamRole | null> {
  const rows = await sql<{ role: TeamRole }>(
    "select tm.role from team_members tm join teams t on t.id = tm.team_id where tm.team_id = $1 and tm.user_id = $2 and t.org_id = $3",
    [teamId, userId, orgId()],
  );
  return rows[0]?.role ?? null;
}
