import "server-only";

import { createHash, randomBytes } from "node:crypto";
import {
  cleanDisplayName,
  cleanEmail,
  normalizeUsername,
  passwordError,
  usernameError,
} from "./account-policy";
import { sql, withTransaction } from "./db";
import { acceptAdminSecret } from "./admin-login";
import { originAllowed } from "./origin";
import { hashPassword, secretsMatch, verifyPassword } from "./password";
import { RATE_LIMIT_SQL } from "./rate-limit-sql";

const COOKIE = "meridian_session";
const WEEK = 7 * 24 * 60 * 60;

export type UserRole = "admin" | "member";
export type SessionUser = {
  id: string;
  username: string;
  role: UserRole;
  displayName: string;
  email: string;
};

type UserRow = {
  id: string;
  username: string;
  role: string;
  display_name: string;
  email: string;
  password_hash?: string;
};

const USER_FIELDS = "id, username, role, display_name, email";

export const FORGOT_MESSAGE =
  "If an account matches, and mail delivery is available for it, a reset link is on its way. The link expires in 30 minutes and works once.";

export function accessSecret(): string {
  return process.env.MERIDIAN_ACCESS_SECRET?.trim() ?? "";
}

export async function loginAvailable(): Promise<boolean> {
  if (accessSecret()) {
    await ensureBootstrapAdmin();
    return true;
  }
  const rows = await sql<{ count: string }>("select count(*)::text as count from users");
  return Number(rows[0]?.count ?? 0) > 0;
}

export async function ensureBootstrapAdmin(): Promise<void> {
  const secret = accessSecret();
  if (!secret) return;
  const existing = await sql<{ id: string }>("select id from users where username = 'admin'");
  if (!existing[0]) {
    const id = randomBytes(16).toString("hex");
    await sql(
      `insert into users (id, username, password_hash, role, display_name)
       values ($1, 'admin', $2, 'admin', 'Administrator')
       on conflict (username) do nothing`,
      [id, await hashPassword(secret)],
    );
  }
  await sql("update users set role = 'admin' where username = 'admin' and role <> 'admin'");
  const admins = await sql<{ id: string }>("select id from users where username = 'admin' and role = 'admin'");
  const ready = await sql<{ ok: boolean | string | null }>("select to_regclass('public.rbac_roles') is not null as ok");
  const rbacReady = ready[0]?.ok === true || ready[0]?.ok === "t" || ready[0]?.ok === "true";
  if (admins[0] && rbacReady) {
    await sql(
      `insert into rbac_assignments (id, role_id, subject_type, subject_id, resource_type, resource_id, granted_by)
       select $1, 'role-admin', 'user', $2, 'workspace', null, $2
       where exists (select 1 from rbac_roles where id = 'role-admin')
       on conflict (id) do nothing`,
      [`assign-admin-${admins[0].id}`, admins[0].id],
    );
  }
}

export async function authenticate(username: string, password: string): Promise<SessionUser | null> {
  const name = normalizeUsername(username);
  if (!name || !password) return null;
  if (name === "admin") {
    const admin = await sql<UserRow>(`select ${USER_FIELDS}, password_hash from users where username = 'admin'`);
    const passwordMatchesStored = Boolean(admin[0] && (await verifyPassword(password, admin[0].password_hash ?? "")));
    const decision = acceptAdminSecret({
      accountExists: Boolean(admin[0]),
      passwordMatchesStored,
      passwordMatchesSecret: secretsMatch(password, accessSecret()),
    });
    if (decision === "reject" || (!admin[0] && decision !== "bootstrap")) return null;
    if (decision === "bootstrap") {
      await ensureBootstrapAdmin();
      const created = await sql<UserRow>(`select ${USER_FIELDS}, password_hash from users where username = 'admin'`);
      if (!created[0] || !(await verifyPassword(password, created[0].password_hash ?? ""))) return null;
      return sessionFrom(created[0]);
    }
    return admin[0] ? sessionFrom(admin[0]) : null;
  }
  const rows = await sql<UserRow>(`select ${USER_FIELDS}, password_hash from users where username = $1`, [name]);
  if (!rows[0] || !(await verifyPassword(password, rows[0].password_hash ?? ""))) return null;
  return sessionFrom(rows[0]);
}

export async function registerUser(input: {
  username: string;
  password: string;
  displayName: string;
  email: string;
  /** True only when a trusted party (an administrator) supplied the email. Self-service sign-up leaves it false. */
  emailVerified?: boolean;
}): Promise<{ ok: true; user: SessionUser } | { ok: false; error: string }> {
  const nameError = usernameError(input.username);
  if (nameError) return { ok: false, error: nameError };
  const name = normalizeUsername(input.username);
  const secretError = passwordError(input.password, name);
  if (secretError) return { ok: false, error: secretError };
  const email = cleanEmail(input.email);
  if (!email.ok) return email;
  const id = randomBytes(16).toString("hex");
  try {
    await sql(
      `insert into users (id, username, password_hash, display_name, email, email_verified, role)
       values ($1, $2, $3, $4, $5, $6, 'member')`,
      [id, name, await hashPassword(input.password), cleanDisplayName(input.displayName), email.email, Boolean(email.email) && input.emailVerified === true],
    );
  } catch {
    return { ok: false, error: "That username is already taken." };
  }
  const created = await sql<UserRow>(`select ${USER_FIELDS} from users where id = $1`, [id]);
  if (!created[0]) return { ok: false, error: "That username is already taken." };
  return { ok: true, user: sessionFrom(created[0]) };
}

export async function deleteAccount(actor: SessionUser, username: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (actor.role !== "admin") return { ok: false, error: "Only an administrator can delete an account." };
  const name = normalizeUsername(username);
  if (!name) return { ok: false, error: "No account uses that username." };
  const rows = await sql<{ id: string; role: string }>("select id, role from users where username = $1", [name]);
  const target = rows[0];
  if (!target) return { ok: false, error: "No account uses that username." };
  if (target.id === actor.id) return { ok: false, error: "You cannot delete the account you are signed in with." };
  if (target.role === "admin") {
    const admins = await sql<{ count: string }>("select count(*)::text as count from users where role = 'admin'");
    if (Number(admins[0]?.count ?? 0) <= 1) return { ok: false, error: "Keep at least one administrator." };
  }
  try {
    await withTransaction(async (query) => {
    await query("delete from share_links where created_by = $1", [target.id]);
    await query("update teams set created_by = $2 where created_by = $1", [target.id, actor.id]);
    await query("update team_sheets set added_by = $2 where added_by = $1", [target.id, actor.id]);
    await query("delete from saved_estimates where owner_id = $1", [target.id]);
    await query(
      `update saved_estimate_versions v set author_id = e.owner_id
       from saved_estimates e where v.estimate_id = e.id and v.author_id = $1`,
      [target.id],
    );
    await query(
      `update saved_estimate_versions v set owner_id = e.owner_id
       from saved_estimates e where v.estimate_id = e.id and v.owner_id = $1`,
      [target.id],
    );
    await query(
      `update saved_estimate_costing_urls u set author_id = e.owner_id
       from saved_estimate_versions v
       join saved_estimates e on e.id = v.estimate_id
       where u.version_id = v.id and u.author_id = $1`,
      [target.id],
    );
    await query("update saved_estimate_grants set granted_by = $2 where granted_by = $1", [target.id, actor.id]);
    await query(
      `update saved_estimate_grants set revoked_at = now()
       where grantee_type = 'user' and grantee_id = $1 and revoked_at is null`,
      [target.id],
    );
    await query("update saved_estimate_audit set actor_id = $2 where actor_id = $1", [target.id, actor.id]);
    const rbac = await query<{ ok: boolean | string | null }>("select to_regclass('public.rbac_assignments') is not null as ok");
    if (rbac[0]?.ok === true || rbac[0]?.ok === "t" || rbac[0]?.ok === "true") {
      await query("update rbac_assignments set granted_by = $2 where granted_by = $1", [target.id, actor.id]);
      await query("delete from rbac_assignments where subject_type = 'user' and subject_id = $1", [target.id]);
      await query("update rbac_audit set actor_id = $2 where actor_id = $1", [target.id, actor.id]);
    }
    const teamEstimates = await query<{ ok: boolean | string | null }>("select to_regclass('public.team_estimates') is not null as ok");
    if (teamEstimates[0]?.ok === true || teamEstimates[0]?.ok === "t" || teamEstimates[0]?.ok === "true") {
      await query("update team_estimates set added_by = $2 where added_by = $1", [target.id, actor.id]);
    }
    await query("delete from users where id = $1", [target.id]);
    });
    return { ok: true };
  } catch {
    return { ok: false, error: "That account could not be deleted because other records still refer to it." };
  }
}

export async function createUser(
  username: string,
  password: string,
  displayName = "",
  emailRaw = "",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await registerUser({ username, password, displayName, email: emailRaw, emailVerified: true });
  if (!result.ok) return result;
  return { ok: true };
}

export async function updateProfile(
  userId: string,
  displayName: string,
  emailRaw: string,
): Promise<{ ok: true; user: SessionUser } | { ok: false; error: string }> {
  const email = cleanEmail(emailRaw);
  if (!email.ok) return email;
  // Changing the address drops its verified status; keeping the same address keeps it.
  await sql("update users set display_name = $1, email = $2, email_verified = (email_verified and email = $2) where id = $3", [
    cleanDisplayName(displayName),
    email.email,
    userId,
  ]);
  const rows = await sql<UserRow>(`select ${USER_FIELDS} from users where id = $1`, [userId]);
  if (!rows[0]) return { ok: false, error: "That account is no longer available." };
  return { ok: true, user: sessionFrom(rows[0]) };
}

export async function changePassword(
  userId: string,
  current: string,
  next: string,
  keepToken?: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const rows = await sql<{ username: string; password_hash: string }>(
    "select username, password_hash from users where id = $1",
    [userId],
  );
  if (!rows[0]) return { ok: false, error: "Sign in required." };
  if (!(await verifyPassword(current, rows[0].password_hash))) {
    return { ok: false, error: "The current password doesn't match." };
  }
  const secretError = passwordError(next, rows[0].username);
  if (secretError) return { ok: false, error: secretError };
  await sql("update users set password_hash = $1 where id = $2", [await hashPassword(next), userId]);
  await invalidateResetTokens(userId);
  await endSessions(userId, keepToken);
  return { ok: true };
}

export async function findUserByLogin(value: string): Promise<{ id: string; username: string; email: string } | null> {
  const key = value.trim().toLowerCase();
  if (!key || key.length > 254) return null;
  const byName = await sql<{ id: string; username: string; email: string }>(
    "select id, username, email from users where username = $1",
    [key],
  );
  if (byName[0]) return byName[0];
  if (!key.includes("@")) return null;
  const byEmail = await sql<{ id: string; username: string; email: string }>(
    "select id, username, email from users where lower(email) = $1",
    [key],
  );
  if (byEmail.length !== 1) return null;
  return byEmail[0];
}

export async function findUserByUsername(username: string): Promise<SessionUser | null> {
  const name = normalizeUsername(username);
  if (!name) return null;
  const rows = await sql<UserRow>(`select ${USER_FIELDS} from users where username = $1`, [name]);
  return rows[0] ? sessionFrom(rows[0]) : null;
}

export async function issueResetToken(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await invalidateResetTokens(userId);
  await sql(
    "insert into password_reset_tokens (token_hash, user_id, expires_at) values ($1, $2, now() + interval '30 minutes')",
    [hashToken(token), userId],
  );
  return token;
}

export async function completeReset(token: string, password: string): Promise<SessionUser | null> {
  const user = await userForResetToken(token);
  if (!user) return null;
  const secretError = passwordError(password, user.username);
  if (secretError) {
    const error = new Error(secretError);
    (error as Error & { status: number }).status = 400;
    throw error;
  }
  await sql("update users set password_hash = $1 where id = $2", [await hashPassword(password), user.id]);
  await invalidateResetTokens(user.id);
  await endSessions(user.id);
  return user;
}

export async function searchUsers(query: string): Promise<{ username: string }[]> {
  const needle = `${query.trim().toLowerCase().replace(/[%_]/g, "")}%`;
  if (needle === "%") return [];
  return sql<{ username: string }>("select username from users where username like $1 order by username limit 8", [needle]);
}

export async function openSession(userId: string): Promise<{ token: string; maxAge: number }> {
  const token = randomBytes(32).toString("base64url");
  await sql("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '7 days')", [
    hashToken(token),
    userId,
  ]);
  return { token, maxAge: WEEK };
}

export async function userFromToken(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const rows = await sql<UserRow>(
    `select u.id, u.username, u.role, u.display_name, u.email
     from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ? sessionFrom(rows[0]) : null;
}

export async function destroySession(token: string | undefined | null): Promise<void> {
  if (!token) return;
  await sql("delete from sessions where token_hash = $1", [hashToken(token)]);
}

export async function userFromRequest(request: Request): Promise<SessionUser | null> {
  return userFromToken(readCookie(request, COOKIE));
}

export function sessionCookie(token: string, request: Request, maxAge = WEEK): string {
  const parts = [`${COOKIE}=${token}`, "HttpOnly", "SameSite=Lax", "Path=/", `Max-Age=${maxAge}`];
  if (secureCookie(request)) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie(request: Request): string {
  return sessionCookie("", request, 0);
}

export function readCookie(request: Request, name: string): string {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function assertSameOrigin(request: Request) {
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return;
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    if (site !== "same-origin" && site !== "none") {
      const error = new Error("This action has to come from Meridian itself.");
      (error as Error & { status: number }).status = 403;
      throw error;
    }
    return;
  }
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    const error = new Error("This action is missing its origin.");
    (error as Error & { status: number }).status = 403;
    throw error;
  }
  if (!originAllowed(origin, request)) {
    const error = new Error("This action has to come from Meridian itself.");
    (error as Error & { status: number }).status = 403;
    throw error;
  }
}

export async function rateLimit(key: string, limit = 8, windowSec = 15 * 60): Promise<boolean> {
  const rows = await sql<{ hits: number }>(RATE_LIMIT_SQL, [key.slice(0, 200), windowSec]);
  return Number(rows[0]?.hits ?? 1) <= limit;
}

export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

async function userForResetToken(token: string): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const rows = await sql<UserRow>(
    `select u.id, u.username, u.role, u.display_name, u.email
     from password_reset_tokens t
     join users u on u.id = t.user_id
     where t.token_hash = $1 and t.used_at is null and t.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ? sessionFrom(rows[0]) : null;
}

async function invalidateResetTokens(userId: string): Promise<void> {
  await sql("update password_reset_tokens set used_at = now() where user_id = $1 and used_at is null", [userId]);
}

async function endSessions(userId: string, keepRawToken?: string | null): Promise<void> {
  if (keepRawToken) {
    await sql("delete from sessions where user_id = $1 and token_hash <> $2", [userId, hashToken(keepRawToken)]);
    return;
  }
  await sql("delete from sessions where user_id = $1", [userId]);
}

function sessionFrom(row: UserRow): SessionUser {
  return {
    id: row.id,
    username: row.username,
    role: row.role === "admin" ? "admin" : "member",
    displayName: row.display_name ?? "",
    email: row.email ?? "",
  };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function secureCookie(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  return request.url.startsWith("https:");
}
