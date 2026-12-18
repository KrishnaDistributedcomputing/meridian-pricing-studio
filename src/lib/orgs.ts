import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { titleCaseName } from "./account-policy";
import { clearRequestMemo } from "./tenant";
import { sql, withTransaction, type SqlQuery } from "./db";
import { ORG_KINDS, orgKindOf, type OrgKind } from "./org-terms";

export type OrgRole = "owner" | "admin" | "member";
export type OrgStatus = "active" | "suspended";

export type OrgMembership = {
  id: string;
  name: string;
  slug: string;
  status: OrgStatus;
  role: OrgRole;
  /** What the organization prices for: customers (partner), its business units, or its departments. */
  kind?: OrgKind;
};

export type OrgMember = {
  userId: string;
  username: string;
  displayName: string;
  email: string;
  role: OrgRole;
  joinedAt: string;
};

export type OrgInvite = {
  id: string;
  role: "admin" | "member";
  email: string;
  createdBy: string;
  expiresAt: string;
  createdAt: string;
};

const INVITE_DAYS = 14;

export function isOrgAdminRole(role: OrgRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** SQL that is true when the user is an owner or admin of the organization. */
export function orgAdminSql(userParam: string, orgParam: string): string {
  return `exists (select 1 from memberships m_adm where m_adm.user_id = ${userParam} and m_adm.org_id = ${orgParam} and m_adm.role in ('owner', 'admin'))`;
}

/** SQL that is true when the user belongs to the organization. */
export function orgMemberSql(userParam: string, orgParam: string): string {
  return `exists (select 1 from memberships m_mem where m_mem.user_id = ${userParam} and m_mem.org_id = ${orgParam})`;
}

export function cleanOrgName(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) : "";
}

export function slugBase(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "org";
}

export async function listMyOrgs(userId: string): Promise<OrgMembership[]> {
  return sql<OrgMembership>(
    `select o.id, o.name, o.slug, o.status, m.role
     from memberships m join organizations o on o.id = m.org_id
     where m.user_id = $1
     order by o.name, o.id`,
    [userId],
  );
}

/**
 * The organization a session works in: the one the session chose, if the user still belongs to
 * it and it is active; otherwise the one they used last, then the oldest. The choice is saved
 * back to the session. Returns null when the user has no active organization: the app then
 * asks them to create one or accept an invite, rather than inventing one for them.
 */
export async function sessionOrg(user: { id: string }, chosen: string | null, tokenHash: string | null): Promise<OrgMembership | null> {
  const memberships = await sql<OrgMembership & { last_org_id: string | null }>(
    `select o.id, o.name, o.slug, o.status, o.kind, m.role, u.last_org_id
     from memberships m join organizations o on o.id = m.org_id join users u on u.id = m.user_id
     where m.user_id = $1 and o.status = 'active'
     order by m.created_at, o.id`,
    [user.id],
  );
  const last = memberships[0]?.last_org_id ?? null;
  const row = memberships.find((org) => org.id === chosen) ?? memberships.find((org) => org.id === last) ?? memberships[0];
  if (!row) return null;
  if (tokenHash && row.id !== chosen) await sql("update sessions set org_id = $1 where token_hash = $2", [row.id, tokenHash]);
  return { id: row.id, name: row.name, slug: row.slug, status: row.status, role: row.role, kind: orgKindOf(row.kind) };
}

export async function createOrg(userId: string, rawName: string, query: SqlQuery = sql): Promise<OrgMembership> {
  const name = cleanOrgName(rawName) || "My organization";
  const id = `org-${randomBytes(10).toString("hex")}`;
  const base = slugBase(name);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const slug = attempt === 0 ? base : `${base}-${randomBytes(3).toString("hex")}`;
    const rows = await query<{ id: string }>(
      `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)
       on conflict (slug) do nothing returning id`,
      [id, name, slug, userId],
    );
    if (rows[0]) {
      await query("insert into memberships (org_id, user_id, role) values ($1, $2, 'owner')", [id, userId]);
      await query("update users set last_org_id = $1 where id = $2", [id, userId]);
      return { id, name, slug, status: "active", role: "owner", kind: "partner" };
    }
  }
  throw new Error("The organization could not be created.");
}

export async function switchOrg(userId: string, tokenHash: string, orgId: string): Promise<OrgMembership | null> {
  const rows = await sql<OrgMembership>(
    `select o.id, o.name, o.slug, o.status, m.role
     from memberships m join organizations o on o.id = m.org_id
     where m.user_id = $1 and m.org_id = $2 and o.status = 'active'`,
    [userId, orgId],
  );
  if (!rows[0]) return null;
  await sql("update sessions set org_id = $1 where token_hash = $2 and user_id = $3", [orgId, tokenHash, userId]);
  await sql("update users set last_org_id = $1 where id = $2", [orgId, userId]);
  return rows[0];
}

export async function renameOrg(orgId: string, rawName: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const name = cleanOrgName(rawName);
  if (name.length < 2) return { ok: false, error: "Give the organization a name of at least 2 characters." };
  await sql("update organizations set name = $1 where id = $2", [name, orgId]);
  return { ok: true };
}

export async function setOrgKind(orgId: string, value: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ORG_KINDS.includes(value as OrgKind)) return { ok: false, error: "Choose customers, business units or departments." };
  await sql("update organizations set kind = $1 where id = $2", [value, orgId]);
  return { ok: true };
}

export async function listMembers(orgId: string): Promise<OrgMember[]> {
  const rows = await sql<{ user_id: string; username: string; display_name: string; email: string; role: OrgRole; created_at: string }>(
    `select u.id as user_id, u.username, u.display_name, u.email, m.role, m.created_at
     from memberships m join users u on u.id = m.user_id
     where m.org_id = $1
     order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.username`,
    [orgId],
  );
  return rows.map((row) => ({
    userId: row.user_id,
    username: row.username,
    displayName: titleCaseName(row.display_name ?? ""),
    email: row.email ?? "",
    role: row.role,
    joinedAt: new Date(row.created_at).toISOString(),
  }));
}

export async function memberRole(orgId: string, userId: string): Promise<OrgRole | null> {
  const rows = await sql<{ role: OrgRole }>("select role from memberships where org_id = $1 and user_id = $2", [orgId, userId]);
  return rows[0]?.role ?? null;
}

/** The member of this organization with that username, or null: people outside it are not found. */
export async function memberByUsername(orgId: string, username: string): Promise<{ id: string; username: string; email: string } | null> {
  const rows = await sql<{ id: string; username: string; email: string }>(
    `select u.id, u.username, u.email from users u
     join memberships m on m.user_id = u.id and m.org_id = $1
     where u.username = $2`,
    [orgId, username.trim().toLowerCase()],
  );
  return rows[0] ?? null;
}

export async function setMemberRole(orgId: string, actorRole: OrgRole, userId: string, role: OrgRole): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!["owner", "admin", "member"].includes(role)) return { ok: false, error: "Choose owner, admin or member." };
  const current = await memberRole(orgId, userId);
  if (!current) return { ok: false, error: "That person is not in this organization." };
  if ((current === "owner" || role === "owner") && actorRole !== "owner") return { ok: false, error: "Only an owner can add or remove owners." };
  if (current === "owner" && role !== "owner" && (await ownerCount(orgId)) <= 1) return { ok: false, error: "Keep at least one owner." };
  await sql("update memberships set role = $1 where org_id = $2 and user_id = $3", [role, orgId, userId]);
  clearRequestMemo();
  return { ok: true };
}

async function ownerCount(orgId: string, query: SqlQuery = sql): Promise<number> {
  const rows = await query<{ count: string }>("select count(*)::text as count from memberships where org_id = $1 and role = 'owner'", [orgId]);
  return Number(rows[0]?.count ?? 0);
}

/**
 * Takes someone out of an organization. Work they created there stays with the organization:
 * their sheets and saved estimates pass to the person removing them, and their access inside
 * the organization (shares, team places, grants, role assignments) ends. Their account and
 * their other organizations are untouched.
 */
export async function removeMember(orgId: string, actor: { id: string; orgRole: OrgRole }, userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (userId === actor.id) return { ok: false, error: "Use Leave organization to remove yourself." };
  const role = await memberRole(orgId, userId);
  if (!role) return { ok: false, error: "That person is not in this organization." };
  if (role === "owner" && actor.orgRole !== "owner") return { ok: false, error: "Only an owner can remove another owner." };
  return detachMember(orgId, userId, actor.id);
}

export async function leaveOrg(orgId: string, userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const role = await memberRole(orgId, userId);
  if (!role) return { ok: false, error: "You are not in this organization." };
  if (role === "owner" && (await ownerCount(orgId)) <= 1) return { ok: false, error: "Make someone else an owner before you leave." };
  const heir = await sql<{ user_id: string }>(
    `select user_id from memberships where org_id = $1 and user_id <> $2
     order by case role when 'owner' then 0 when 'admin' then 1 else 2 end, created_at limit 1`,
    [orgId, userId],
  );
  if (!heir[0]) return { ok: false, error: "You are the only member. Delete the organization instead." };
  return detachMember(orgId, userId, heir[0].user_id);
}

async function detachMember(orgId: string, userId: string, heirId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await withTransaction(async (query) => {
    const current = await query<{ role: OrgRole }>("select role from memberships where org_id = $1 and user_id = $2 for update", [orgId, userId]);
    if (current[0]?.role === "owner" && (await ownerCount(orgId, query)) <= 1) {
      throw Object.assign(new Error("Keep at least one owner."), { status: 400 });
    }
    await query("update sheets set owner_id = $3 where org_id = $1 and owner_id = $2", [orgId, userId, heirId]);
    await query("update saved_estimates set owner_id = $3, updated_at = now() where org_id = $1 and owner_id = $2", [orgId, userId, heirId]);
    await query("delete from sheet_shares where user_id = $2 and sheet_id in (select id from sheets where org_id = $1)", [orgId, userId]);
    await query("delete from team_members where user_id = $2 and team_id in (select id from teams where org_id = $1)", [orgId, userId]);
    await query(
      `update saved_estimate_grants set revoked_at = now()
       where grantee_type = 'user' and grantee_id = $2 and revoked_at is null
         and estimate_id in (select id from saved_estimates where org_id = $1)`,
      [orgId, userId],
    );
    await query("delete from rbac_assignments where org_id = $1 and subject_type = 'user' and subject_id = $2", [orgId, userId]);
    await query("update sessions set org_id = null where user_id = $2 and org_id = $1", [orgId, userId]);
    await query("delete from memberships where org_id = $1 and user_id = $2", [orgId, userId]);
    clearRequestMemo();
  });
  return { ok: true };
}

export async function createInvite(orgId: string, actorId: string, roleRaw: string, emailRaw: string): Promise<{ ok: true; token: string; expiresAt: string } | { ok: false; error: string }> {
  const role = roleRaw === "admin" ? "admin" : roleRaw === "member" || !roleRaw ? "member" : null;
  if (!role) return { ok: false, error: "Invite someone as an admin or a member." };
  const email = typeof emailRaw === "string" ? emailRaw.trim().toLowerCase().slice(0, 254) : "";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid email, or leave it blank for a link anyone can use once." };
  const token = randomBytes(24).toString("base64url");
  const rows = await sql<{ expires_at: string }>(
    `insert into org_invites (token_hash, org_id, role, email, created_by, expires_at)
     values ($1, $2, $3, $4, $5, now() + ($6 || ' days')::interval)
     returning expires_at`,
    [hashToken(token), orgId, role, email, actorId, String(INVITE_DAYS)],
  );
  return { ok: true, token, expiresAt: new Date(rows[0].expires_at).toISOString() };
}

export async function listInvites(orgId: string): Promise<OrgInvite[]> {
  const rows = await sql<{ token_hash: string; role: "admin" | "member"; email: string; created_by: string | null; expires_at: string; created_at: string }>(
    `select i.token_hash, i.role, i.email, coalesce(u.username, '') as created_by, i.expires_at, i.created_at
     from org_invites i left join users u on u.id = i.created_by
     where i.org_id = $1 and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
     order by i.created_at desc limit 100`,
    [orgId],
  );
  return rows.map((row) => ({
    // The hash identifies the invite for revocation; the token itself is only shown once.
    id: row.token_hash.slice(0, 16),
    role: row.role,
    email: row.email,
    createdBy: row.created_by ?? "",
    expiresAt: new Date(row.expires_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export async function revokeInvite(orgId: string, id: string): Promise<boolean> {
  if (!/^[a-f0-9]{16}$/.test(id)) return false;
  const rows = await sql("update org_invites set revoked_at = now() where org_id = $1 and left(token_hash, 16) = $2 and accepted_at is null and revoked_at is null returning org_id", [orgId, id]);
  return rows.length > 0;
}

export async function inviteDetails(token: string): Promise<{ orgId: string; orgName: string; role: string; email: string } | null> {
  if (!token || token.length > 100) return null;
  const rows = await sql<{ id: string; name: string; role: string; email: string }>(
    `select o.id, o.name, i.role, i.email from org_invites i join organizations o on o.id = i.org_id
     where i.token_hash = $1 and i.accepted_at is null and i.revoked_at is null and i.expires_at > now() and o.status = 'active'`,
    [hashToken(token)],
  );
  return rows[0] ? { orgId: rows[0].id, orgName: rows[0].name, role: rows[0].role, email: rows[0].email } : null;
}

/**
 * Joins an organization with an invite. The link is the credential: it is random, stored only
 * as a hash, works once and expires. An email on the invite says where it was sent; it is not
 * checked against the account, because whoever holds the link could set that email anyway.
 * Accepting marks the invite used inside a locked transaction, so a link cannot be used twice.
 */
export async function acceptInvite(token: string, user: { id: string }): Promise<{ ok: true; orgId: string } | { ok: false; error: string }> {
  if (!token || token.length > 100) return { ok: false, error: "This invite is no longer valid." };
  return withTransaction(async (query) => {
    const rows = await query<{ org_id: string; role: "admin" | "member"; email: string }>(
      `select i.org_id, i.role, i.email from org_invites i join organizations o on o.id = i.org_id
       where i.token_hash = $1 and i.accepted_at is null and i.revoked_at is null and i.expires_at > now() and o.status = 'active'
       for update of i`,
      [hashToken(token)],
    );
    const invite = rows[0];
    if (!invite) return { ok: false as const, error: "This invite is no longer valid." };
    const already = await query("select 1 from memberships where org_id = $1 and user_id = $2", [invite.org_id, user.id]);
    if (already.length) return { ok: true as const, orgId: invite.org_id };
    await query("update org_invites set accepted_at = now(), accepted_by = $2 where token_hash = $1", [hashToken(token), user.id]);
    await query(
      `insert into memberships (org_id, user_id, role) values ($1, $2, $3)
       on conflict (org_id, user_id) do nothing`,
      [invite.org_id, user.id, invite.role],
    );
    await query("update users set last_org_id = $1 where id = $2", [invite.org_id, user.id]);
    return { ok: true as const, orgId: invite.org_id };
  });
}

export async function addMemberDirect(orgId: string, userId: string, role: OrgRole = "member", query: SqlQuery = sql): Promise<void> {
  await query("insert into memberships (org_id, user_id, role) values ($1, $2, $3) on conflict (org_id, user_id) do nothing", [orgId, userId, role]);
}

/* ------------------------- platform administration ------------------------- */

export type PlatformOrg = {
  id: string;
  name: string;
  slug: string;
  status: OrgStatus;
  createdAt: string;
  members: number;
  sheets: number;
  estimates: number;
  owners: string[];
};

export async function listAllOrgs(query = ""): Promise<PlatformOrg[]> {
  const needle = `%${query.trim().toLowerCase().replace(/[%_]/g, "")}%`;
  const rows = await sql<{ id: string; name: string; slug: string; status: OrgStatus; created_at: string; members: string; sheets: string; estimates: string; owners: string | null }>(
    `select o.id, o.name, o.slug, o.status, o.created_at,
            (select count(*) from memberships m where m.org_id = o.id)::text as members,
            (select count(*) from sheets s where s.org_id = o.id)::text as sheets,
            (select count(*) from saved_estimates e where e.org_id = o.id and e.status <> 'deleted')::text as estimates,
            (select string_agg(u.username, ', ' order by u.username) from memberships m join users u on u.id = m.user_id where m.org_id = o.id and m.role = 'owner') as owners
     from organizations o
     where lower(o.name) like $1 or o.slug like $1
     order by o.created_at desc
     limit 300`,
    [needle],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    members: Number(row.members),
    sheets: Number(row.sheets),
    estimates: Number(row.estimates),
    owners: row.owners ? row.owners.split(", ") : [],
  }));
}

export async function setOrgStatus(orgId: string, status: OrgStatus): Promise<boolean> {
  if (status !== "active" && status !== "suspended") return false;
  const rows = await sql("update organizations set status = $1 where id = $2 returning id", [status, orgId]);
  if (rows[0] && status === "suspended") await sql("update sessions set org_id = null where org_id = $1", [orgId]);
  return rows.length > 0;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
