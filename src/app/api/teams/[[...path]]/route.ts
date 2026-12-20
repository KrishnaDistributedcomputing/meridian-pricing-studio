import { rateLimit, type SessionUser } from "@/lib/auth";
import { assignmentGrants, checkPermission, recordAudit } from "@/lib/rbac";
import {
  addTeamMember,
  attachTeamEstimate,
  attachTeamSheet,
  createTeam,
  deleteTeam,
  detachTeamEstimate,
  detachTeamSheet,
  listTeams,
  removeTeamMember,
} from "@/lib/teams";
import { stringValue, readBody, json } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("teams", teamsRoute);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function teamsRoute(request: Request, user: SessionUser, slug: string) {
  if (slug === "teams" && request.method === "GET") return json({ teams: await listTeams(user.id) });
  if (slug === "teams" && request.method === "POST") {
    if (!(await checkPermission(user.id, "teams:manage", { resourceType: "workspace" }))) return json({ error: "You do not have permission to manage teams." }, 403);
    return createTeamRoute(request, user);
  }
  const teamMembers = slug.match(/^teams\/([^/]+)\/members$/);
  if (teamMembers && request.method === "POST") return addMemberRoute(request, user, decodeURIComponent(teamMembers[1]));
  const teamMember = slug.match(/^teams\/([^/]+)\/members\/([^/]+)$/);
  if (teamMember && request.method === "DELETE") {
    const teamId = decodeURIComponent(teamMember[1]);
    const result = await removeTeamMember(user.id, teamId, decodeURIComponent(teamMember[2]), await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }));
    if (result.ok) await recordAudit(user.id, "team_member_removed", "success", "team", teamId);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  const teamSheets = slug.match(/^teams\/([^/]+)\/sheets$/);
  if (teamSheets && request.method === "POST") return attachSheetRoute(request, user, decodeURIComponent(teamSheets[1]));
  const teamSheet = slug.match(/^teams\/([^/]+)\/sheets\/([^/]+)$/);
  if (teamSheet && request.method === "DELETE") {
    const teamId = decodeURIComponent(teamSheet[1]);
    const result = await detachTeamSheet(user.id, teamId, decodeURIComponent(teamSheet[2]), await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }));
    if (result.ok) await recordAudit(user.id, "team_sheet_detached", "success", "team", teamId);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  const teamEstimates = slug.match(/^teams\/([^/]+)\/estimates$/);
  if (teamEstimates && request.method === "POST") return attachEstimateRoute(request, user, decodeURIComponent(teamEstimates[1]));
  const teamEstimate = slug.match(/^teams\/([^/]+)\/estimates\/([^/]+)$/);
  if (teamEstimate && request.method === "DELETE") {
    const teamId = decodeURIComponent(teamEstimate[1]);
    const result = await detachTeamEstimate(user.id, teamId, decodeURIComponent(teamEstimate[2]), await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }));
    if (result.ok) await recordAudit(user.id, "team_estimate_detached", "success", "team", teamId);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  const teamOne = slug.match(/^teams\/([^/]+)$/);
  if (teamOne && request.method === "DELETE") {
    const teamId = decodeURIComponent(teamOne[1]);
    if (!(await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }))) {
      return json({ error: "Only a team owner can delete the team." }, 403);
    }
    const result = await deleteTeam(user.id, teamId, true);
    if (result.ok) await recordAudit(user.id, "team_deleted", "success", "team", teamId);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  return json({ error: "Not found." }, 404);
}

async function createTeamRoute(request: Request, user: SessionUser) {
  if (!(await rateLimit(`teams:${user.id}`, 20, 60 * 60))) return json({ error: "Too many teams were created just now." }, 429);
  const body = await readBody(request);
  const result = await createTeam(user, stringValue(body, "name"), stringValue(body, "description"));
  if (result.ok) await recordAudit(user.id, "team_created", "success", "team", result.team.id);
  return result.ok ? json({ team: result.team }, 201) : json({ error: result.error }, 400);
}

async function addMemberRoute(request: Request, user: SessionUser, teamId: string) {
  if (!(await rateLimit(`team-members:${user.id}`, 40, 60 * 60))) return json({ error: "Too many member changes. Wait a while." }, 429);
  const body = await readBody(request);
  const result = await addTeamMember(user.id, teamId, stringValue(body, "username"), stringValue(body, "role"), await checkPermission(user.id, "teams:manage", { resourceType: "team", resourceId: teamId }));
  if (result.ok) await recordAudit(user.id, "team_member_added", "success", "team", teamId);
  return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
}

async function attachSheetRoute(request: Request, user: SessionUser, teamId: string) {
  const body = await readBody(request);
  const sheetId = stringValue(body, "sheetId");
  const elevated = await assignmentGrants(user.id, "teams:manage", { resourceType: "team", resourceId: teamId });
  const result = await attachTeamSheet(user.id, teamId, sheetId, elevated);
  if (result.ok) await recordAudit(user.id, "team_sheet_attached", "success", "team", teamId);
  return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
}

async function attachEstimateRoute(request: Request, user: SessionUser, teamId: string) {
  const body = await readBody(request);
  const estimateId = stringValue(body, "estimateId");
  const elevated = await assignmentGrants(user.id, "teams:manage", { resourceType: "team", resourceId: teamId });
  const result = await attachTeamEstimate(user.id, teamId, estimateId, elevated);
  if (result.ok) await recordAudit(user.id, "team_estimate_attached", "success", "team", teamId);
  return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
}
