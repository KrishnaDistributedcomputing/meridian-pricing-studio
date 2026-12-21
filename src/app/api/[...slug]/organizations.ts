import { rateLimit, sessionTokenHash, type SessionUser } from "@/lib/auth";
import { sendSummary, smtpConfigured } from "@/lib/email";
import { setWeeklyReport, weeklyReportSetting } from "@/lib/weekly-report";
import { recordAudit } from "@/lib/rbac";
import { publicOrigin } from "@/lib/origin";
import {
  acceptInvite,
  cleanOrgName,
  createInvite,
  createOrg,
  isOrgAdminRole,
  leaveOrg,
  listAllOrgs,
  listInvites,
  listMembers,
  listMyOrgs,
  removeMember,
  renameOrg,
  setOrgKind,
  revokeInvite,
  setMemberRole,
  setOrgStatus,
  switchOrg,
  type OrgRole,
} from "@/lib/orgs";
import { stringValue, readBody, json, param } from "@/app/api/_shared/http";

/**
 * Organization routes. These work before the user has an organization (create, accept an invite)
 * and act on the session's organization by id, so they do not need runInOrg. Returns null when
 * the slug is not one of them.
 */
export async function orgRoute(request: Request, slug: string, user: SessionUser): Promise<Response | null> {
  if (slug === "orgs" && request.method === "GET") {
    return json({ current: user.orgId, orgs: (await listMyOrgs(user.id)).filter((org) => org.status === "active") });
  }
  if (slug === "orgs" && request.method === "POST") {
    if (!(await rateLimit(`org-create:${user.id}`, 5, 60 * 60))) return json({ error: "Too many organizations were created just now." }, 429);
    const name = cleanOrgName(stringValue(await readBody(request), "name"));
    if (name.length < 2) return json({ error: "Give the organization a name of at least 2 characters." }, 400);
    const org = await createOrg(user.id, name);
    const tokenHash = sessionTokenHash(request);
    if (tokenHash) await switchOrg(user.id, tokenHash, org.id);
    return json({ org }, 201);
  }
  if (slug === "orgs/switch" && request.method === "POST") {
    const tokenHash = sessionTokenHash(request);
    if (!tokenHash) return json({ error: "Sign in again to switch organization." }, 401);
    const org = await switchOrg(user.id, tokenHash, stringValue(await readBody(request), "orgId"));
    return org ? json({ org }) : json({ error: "You are not a member of that organization." }, 404);
  }
  const accept = slug.match(/^invites\/([A-Za-z0-9_-]{20,80})\/accept$/);
  if (accept && request.method === "POST") {
    if (!(await rateLimit(`invite-accept:${user.id}`, 20, 60 * 60))) return json({ error: "Too many attempts. Wait a while." }, 429);
    const result = await acceptInvite(accept[1], user);
    if (!result.ok) return json({ error: result.error }, 400);
    const tokenHash = sessionTokenHash(request);
    const org = tokenHash ? await switchOrg(user.id, tokenHash, result.orgId) : null;
    return json({ org });
  }

  if (slug === "platform/orgs" || slug.startsWith("platform/orgs/")) {
    if (!user.platformAdmin) return json({ error: "Only platform administrators can see every organization." }, 403);
    if (slug === "platform/orgs" && request.method === "GET") return json({ orgs: await listAllOrgs(param(request, "q")) });
    const target = slug.match(/^platform\/orgs\/(org-[a-z0-9-]{3,40})$/);
    if (target && request.method === "PATCH") {
      const status = stringValue(await readBody(request), "status");
      if (status !== "active" && status !== "suspended") return json({ error: "Choose active or suspended." }, 400);
      if (status === "suspended" && target[1] === user.orgId) return json({ error: "Switch to another organization before suspending this one." }, 400);
      return (await setOrgStatus(target[1], status)) ? json({ ok: true }) : json({ error: "Organization not found." }, 404);
    }
    return json({ error: "Not found." }, 404);
  }

  if (slug !== "org" && !slug.startsWith("org/")) return null;
  if (!user.orgId || !user.orgRole) return json({ error: "Join or create an organization to continue.", code: "no_org" }, 403);
  const orgId = user.orgId;
  const admin = isOrgAdminRole(user.orgRole);
  if (slug === "org" && request.method === "GET") {
    return json({
      org: { id: orgId, name: user.orgName, slug: user.orgSlug, role: user.orgRole, kind: user.orgKind },
      me: user.id,
      members: await listMembers(orgId),
      invites: admin ? await listInvites(orgId) : [],
      canManage: admin,
    });
  }
  if (slug === "org/weekly-report" && request.method === "GET") return json({ on: await weeklyReportSetting(orgId, user.id), emailReady: smtpConfigured() });
  if (slug === "org/weekly-report" && request.method === "PATCH") {
    const body = await readBody(request);
    await setWeeklyReport(orgId, user.id, Boolean(body && typeof body === "object" && (body as Record<string, unknown>).on === true));
    return json({ on: await weeklyReportSetting(orgId, user.id) });
  }
  if (slug === "org/leave" && request.method === "POST") {
    const result = await leaveOrg(orgId, user.id);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  if (!admin) return json({ error: "Only organization owners and admins can do that." }, 403);
  if (slug === "org" && request.method === "PATCH") {
    const body = await readBody(request);
    if (body && typeof body === "object" && "kind" in body) {
      const result = await setOrgKind(orgId, (body as { kind?: unknown }).kind);
      if (!result.ok) return json({ error: result.error }, 400);
      await recordAudit(user.id, "org_kind_changed", "success", "organization", orgId);
      if (!("name" in body)) return json({ ok: true });
    }
    const result = await renameOrg(orgId, stringValue(body, "name"));
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  if (slug === "org/invites" && request.method === "POST") {
    if (!(await rateLimit(`org-invite:${user.id}`, 50, 60 * 60))) return json({ error: "Too many invites just now. Wait a while." }, 429);
    const body = await readBody(request);
    const result = await createInvite(orgId, user.id, stringValue(body, "role"), stringValue(body, "email"));
    if (!result.ok) return json({ error: result.error }, 400);
    const path = `/join/${result.token}`;
    const email = stringValue(body, "email").toLowerCase();
    let emailed = false;
    const origin = publicOrigin(request);
    if (email && origin && smtpConfigured()) {
      const sent = await sendSummary({
        to: [email],
        subject: `Join ${user.orgName} on Meridian`,
        text: [
          `${user.displayName || user.username} invited you to join ${user.orgName} on Meridian, the Azure pricing studio.`,
          "Accept the invite with this link. It works once and expires in 14 days:",
          `${origin}${path}`,
        ].join("\n"),
      });
      emailed = sent.sent;
    }
    return json({ path, expiresAt: result.expiresAt, emailed }, 201);
  }
  const invite = slug.match(/^org\/invites\/([a-f0-9]{16})$/);
  if (invite && request.method === "DELETE") {
    return (await revokeInvite(orgId, invite[1])) ? json({ ok: true }) : json({ error: "Invite not found." }, 404);
  }
  const member = slug.match(/^org\/members\/([^/]+)$/);
  if (member && request.method === "PATCH") {
    const role = stringValue(await readBody(request), "role") as OrgRole;
    const result = await setMemberRole(orgId, user.orgRole, decodeURIComponent(member[1]), role);
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  if (member && request.method === "DELETE") {
    const result = await removeMember(orgId, { id: user.id, orgRole: user.orgRole }, decodeURIComponent(member[1]));
    return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
  }
  return json({ error: "Not found." }, 404);
}
