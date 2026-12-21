import { connectionFailure } from "@/lib/pg-pool";
import { cookies } from "next/headers";
import { passwordsMatch } from "@/lib/account-policy";
import {
  accessSecret,
  authenticate,
  changePassword,
  clearCookie,
  clientKey,
  completeReset,
  destroySession,
  findUserByLogin,
  FORGOT_MESSAGE,
  issueResetToken,
  loginAvailable,
  loginStatus,
  openSession,
  rateLimit,
  registerUser,
  sessionCookie,
  updateProfile,
  type SessionUser,
} from "@/lib/auth";
import { sendSummary, smtpConfigured } from "@/lib/email";
import { beginOAuth, completeOAuth, providerStatus } from "@/lib/oauth";
import { publicOrigin } from "@/lib/origin";
import { acceptInvite, cleanOrgName, createOrg, inviteDetails } from "@/lib/orgs";
import { stringValue, rawString, readBody, json } from "@/app/api/_shared/http";

export async function publicAuth(request: Request, slug: string) {
  if (slug === "auth/providers" && request.method === "GET") return json(providerStatus());
  if (slug === "auth/google" && request.method === "GET") return beginOAuth("google", request);
  if (slug === "auth/microsoft" && request.method === "GET") return beginOAuth("microsoft", request);
  if (slug === "auth/callback/google" && request.method === "GET") return completeOAuth("google", request);
  if (slug === "auth/callback/microsoft" && request.method === "GET") return completeOAuth("microsoft", request);
  if (slug === "auth/status" && request.method === "GET") {
    try { return json({ loginAvailable: await loginStatus(), usernameHint: accessSecret() ? "admin" : null }); }
    catch (error) {
      console.error("Account status unavailable", connectionFailure(error) ?? "UNKNOWN");
      return json({ error: "Sign-in status is temporarily unavailable." }, 503);
    }
  }
  if (slug === "auth/login" && request.method === "POST") return await login(request);
  if (slug === "auth/register" && request.method === "POST") return await register(request);
  if (slug === "auth/forgot-password" && request.method === "POST") return await forgotPassword(request);
  if (slug === "auth/reset-password" && request.method === "POST") return await resetPassword(request);
  return null;
}

export async function accountRoute(request: Request, slug: string, user: SessionUser) {
  if (slug === "auth/me" && request.method === "GET") return json(publicUser(user));
  if (slug === "auth/logout" && request.method === "POST") return logout(request);
  if (slug === "auth/profile" && request.method === "PATCH") return saveProfile(request, user);
  if (slug === "auth/password" && request.method === "POST") return savePassword(request, user);
  return null;
}

async function login(request: Request) {
  if (!(await rateLimit(`login:${clientKey(request)}`))) return json({ error: "Too many sign-in attempts. Wait a few minutes." }, 429);
  if (!(await loginAvailable())) {
    return json({ error: "Sign-in is locked until the initial access secret is configured." }, 403);
  }
  const body = await readBody(request);
  const username = stringValue(body, "username");
  const password = rawString(body, "password");
  const user = await authenticate(username, password);
  if (!user) return json({ error: "Those credentials don’t match." }, 401);
  const session = await openSession(user.id);
  return json({ username: user.username }, 200, { "set-cookie": sessionCookie(session.token, request, session.maxAge) });
}

async function logout(request: Request) {
  const jar = await cookies();
  await destroySession(jar.get("meridian_session")?.value);
  return json({ ok: true }, 200, { "set-cookie": clearCookie(request) });
}

async function register(request: Request) {
  if (!(await rateLimit(`register:${clientKey(request)}`, 8))) return json({ error: "Too many accounts were created just now." }, 429);
  if (!(await loginAvailable())) {
    return json({ error: "Accounts stay locked until the initial access secret is configured." }, 403);
  }
  const body = await readBody(request);
  const password = rawString(body, "password");
  if (!passwordsMatch(password, rawString(body, "confirm"))) return json({ error: "Passwords don't match." }, 400);
  // A new account either joins the organization that invited it or creates its own.
  const inviteToken = rawString(body, "invite").trim();
  const orgName = cleanOrgName(stringValue(body, "organization"));
  if (inviteToken) {
    if (!(await inviteDetails(inviteToken))) return json({ error: "This invite is no longer valid. Ask for a new one." }, 400);
  } else if (orgName.length < 2) {
    return json({ error: "Name your organization (at least 2 characters). You can rename it later." }, 400);
  }
  const result = await registerUser({
    username: stringValue(body, "username"),
    password,
    displayName: stringValue(body, "displayName"),
    email: stringValue(body, "email"),
  });
  if (!result.ok) return json({ error: result.error }, 400);
  let orgId: string | null = null;
  if (inviteToken) {
    const joined = await acceptInvite(inviteToken, result.user);
    orgId = joined.ok ? joined.orgId : null;
  } else {
    orgId = (await createOrg(result.user.id, orgName)).id;
  }
  const session = await openSession(result.user.id, orgId);
  return json(publicUser(result.user), 200, { "set-cookie": sessionCookie(session.token, request, session.maxAge) });
}

async function forgotPassword(request: Request) {
  if (!(await rateLimit(`forgot:${clientKey(request)}`, 5))) {
    return json({ error: "Too many reset requests. Wait a few minutes." }, 429);
  }
  const body = await readBody(request);
  const account = await findUserByLogin(stringValue(body, "username"));
  const origin = publicOrigin(request);
  if (account?.email && !origin) console.error("Reset email skipped: set APP_ORIGIN so reset links use a trusted address.");
  if (account?.email && origin && smtpConfigured()) {
    try {
      const token = await issueResetToken(account.id);
      const link = `${origin}/reset-password?token=${encodeURIComponent(token)}`;
      await sendSummary({
        to: [account.email],
        subject: "Reset your Meridian password",
        text: [
          `A password reset was requested for ${account.username}.`,
          "This link works once and expires in 30 minutes:",
          link,
          "",
          "If you did not ask for this, you can ignore the email.",
        ].join("\n"),
      });
    } catch {
      console.error("Reset email failed");
    }
  }
  return json({ message: FORGOT_MESSAGE });
}

async function resetPassword(request: Request) {
  if (!(await rateLimit(`reset:${clientKey(request)}`, 8))) return json({ error: "Too many reset attempts. Wait a few minutes." }, 429);
  const body = await readBody(request);
  const password = rawString(body, "password");
  if (!passwordsMatch(password, rawString(body, "confirm"))) return json({ error: "Passwords don't match." }, 400);
  const user = await completeReset(rawString(body, "token"), password);
  if (!user) return json({ error: "This reset link is no longer valid." }, 400);
  const session = await openSession(user.id);
  return json(publicUser(user), 200, { "set-cookie": sessionCookie(session.token, request, session.maxAge) });
}

async function saveProfile(request: Request, user: SessionUser) {
  const body = await readBody(request);
  const result = await updateProfile(user.id, stringValue(body, "displayName"), stringValue(body, "email"));
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ user: publicUser(result.user) });
}

async function savePassword(request: Request, user: SessionUser) {
  if (!(await rateLimit(`password:${user.id}`, 8))) return json({ error: "Too many password changes. Wait a few minutes." }, 429);
  const body = await readBody(request);
  const password = rawString(body, "password");
  if (!passwordsMatch(password, rawString(body, "confirm"))) return json({ error: "Passwords don't match." }, 400);
  const jar = await cookies();
  const result = await changePassword(user.id, rawString(body, "current"), password, jar.get("meridian_session")?.value);
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true });
}

export function publicUser(user: SessionUser) {
  return {
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    email: user.email,
    platformAdmin: user.platformAdmin,
    displayPreferences: user.displayPreferences,
    org: user.orgId ? { id: user.orgId, name: user.orgName, slug: user.orgSlug, role: user.orgRole, kind: user.orgKind } : null,
  };
}
