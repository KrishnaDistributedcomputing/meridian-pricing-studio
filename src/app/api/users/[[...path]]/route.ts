import { passwordsMatch } from "@/lib/account-policy";
import { createUser, findUserByUsername, issueResetToken, rateLimit, searchUsers, deleteAccount, type SessionUser } from "@/lib/auth";
import { sendSummary, smtpConfigured } from "@/lib/email";
import { publicOrigin } from "@/lib/origin";
import { listMyOrgs } from "@/lib/orgs";
import { stringValue, rawString, readBody, json, param } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("users", usersRoute);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function usersRoute(request: Request, user: SessionUser, slug: string) {
  if (slug === "users" && request.method === "GET") return json({ users: await searchUsers(user.orgId as string, param(request, "q")) });
  if (slug === "users" && request.method === "POST") return createAccount(request, user);
  const resetLink = slug.match(/^users\/([^/]+)\/reset-link$/);
  if (resetLink && request.method === "POST") return adminResetLink(request, user, decodeURIComponent(resetLink[1]));
  const userAccount = slug.match(/^users\/([^/]+)$/);
  if (userAccount && request.method === "DELETE") return removeAccount(user, decodeURIComponent(userAccount[1]));
  return json({ error: "Not found." }, 404);
}

async function removeAccount(actor: SessionUser, username: string) {
  if (actor.role !== "admin") return json({ error: "Only an administrator can delete an account." }, 403);
  const result = await deleteAccount(actor, username);
  return result.ok ? json({ ok: true }) : json({ error: result.error }, 400);
}

async function createAccount(request: Request, actor: SessionUser) {
  if (actor.role !== "admin") return json({ error: "Only an administrator can create accounts." }, 403);
  if (!(await rateLimit(`users:${actor.id}`, 20))) return json({ error: "Too many accounts were created just now." }, 429);
  const body = await readBody(request);
  const password = rawString(body, "password");
  if (!passwordsMatch(password, rawString(body, "confirm"))) return json({ error: "Passwords don't match." }, 400);
  const result = await createUser(actor.orgId as string, stringValue(body, "username"), password, stringValue(body, "displayName"), stringValue(body, "email"));
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true });
}

async function adminResetLink(request: Request, actor: SessionUser, username: string) {
  if (actor.role !== "admin") return json({ error: "Only an administrator can issue a reset link." }, 403);
  if (!(await rateLimit(`reset-link:${actor.id}`, 20))) return json({ error: "Too many reset links. Wait a few minutes." }, 429);
  const target = await findUserByUsername(username);
  if (!target) return json({ error: "No account uses that username." }, 404);
  // An organization admin may only reset people who belong to their organization and no other,
  // so an admin of one organization cannot take over an account that also works in another.
  if (!actor.platformAdmin) {
    const orgs = await listMyOrgs(target.id);
    if (!orgs.some((org) => org.id === actor.orgId)) return json({ error: "No account in this organization uses that username." }, 404);
    if (orgs.length > 1) return json({ error: "This person also belongs to another organization. Ask them to use Forgot password, or ask a platform administrator." }, 403);
  }
  const token = await issueResetToken(target.id);
  const path = `/reset-password?token=${encodeURIComponent(token)}`;
  let emailed = false;
  const origin = publicOrigin(request);
  if (target.email && origin && smtpConfigured()) {
    const sent = await sendSummary({
      to: [target.email],
      subject: "Reset your Meridian password",
      text: `An administrator issued a one-time reset link for ${target.username}. It expires in 30 minutes:\n${origin}${path}`,
    });
    emailed = sent.sent;
  }
  return json({ path, emailed });
}
