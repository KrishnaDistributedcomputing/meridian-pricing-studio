import { orgId } from "../tenant";
import { resolve } from "./access";
import { audit, id, orgSql, type EstimateDb, type EstimateRow } from "./store-core";

/** Sharing a saved estimate with users and teams. */

export async function grantAccess(
  db: EstimateDb,
  actorId: string,
  estimateId: string,
  input: { granteeType: "user" | "team"; granteeId: string; role: "viewer" | "editor"; scope?: "version" | "entire"; pinnedVersion?: number | null; canAccessUrl?: boolean; canDownloadFile?: boolean; canViewNegotiated?: boolean; expiresAt?: string | null },
  manager = false,
) {
  const scope = input.role === "editor" ? "entire" : input.scope ?? "version";
  if (input.role === "editor" && scope !== "entire") return { ok: false as const, code: "invalid", error: "Editors need access to the entire estimate." };
  return db.transaction(async (query) => {
    const found = await resolve(query, actorId, estimateId);
    const row = found?.row ?? (manager
      ? (await query<EstimateRow>(`select * from saved_estimates where id = $1 and org_id = ${orgSql()} and status <> 'deleted'`, [estimateId]))[0]
      : undefined);
    if (!row || row.status === "deleted" || (!manager && found?.access.role !== "owner")) {
      return { ok: false as const, code: "denied", error: "Only the owner can share this estimate." };
    }
    if (input.granteeType === "team") {
      const team = await query("select 1 from teams where id = $1 and org_id = $2", [input.granteeId, orgId()]);
      if (!team.length) return { ok: false as const, code: "invalid", error: "Choose a team in this organization." };
    }
    const pin = scope === "version" ? input.pinnedVersion ?? row.current_version : null;
    if (pin != null && (!Number.isSafeInteger(pin) || pin < 1 || pin > row.current_version)) {
      return { ok: false as const, code: "invalid", error: "Choose an existing estimate version." };
    }
    const grantId = id();
    await query(
      `insert into saved_estimate_grants (
        id, estimate_id, grantee_type, grantee_id, role, scope, pinned_version_number,
        can_access_url, can_download_file, can_view_negotiated_pricing, expires_at, granted_by
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [grantId, estimateId, input.granteeType, input.granteeId, input.role, scope, pin, Boolean(input.canAccessUrl), Boolean(input.canDownloadFile), Boolean(input.canViewNegotiated), input.expiresAt ?? null, actorId],
    );
    await audit(query, estimateId, pin, actorId, "shared", "success");
    return { ok: true as const, id: grantId };
  });
}

export async function updateGrant(db: EstimateDb, actorId: string, estimateId: string, grantId: string, patch: { canAccessUrl?: boolean; canDownloadFile?: boolean; canViewNegotiated?: boolean; expiresAt?: string | null }, manager = false) {
  return db.transaction(async (query) => {
    const found = await resolve(query, actorId, estimateId);
    if ((!found || found.access.role !== "owner") && !manager) return { ok: false as const, code: "denied", error: "Only the owner can change access." };
    if (manager && !found) {
      const rows = await query(`select id from saved_estimates where id = $1 and org_id = ${orgSql()}`, [estimateId]);
      if (!rows[0]) return { ok: false as const, code: "denied", error: "Only the owner can change access." };
    }
    await query(
      `update saved_estimate_grants
       set can_access_url = coalesce($3, can_access_url),
           can_download_file = coalesce($4, can_download_file),
           can_view_negotiated_pricing = coalesce($5, can_view_negotiated_pricing)
       where id = $1 and estimate_id = $2 and revoked_at is null`,
      [grantId, estimateId, patch.canAccessUrl ?? null, patch.canDownloadFile ?? null, patch.canViewNegotiated ?? null],
    );
    if (patch.expiresAt !== undefined) {
      await query(`update saved_estimate_grants set expires_at = $3 where id = $1 and estimate_id = $2 and revoked_at is null`, [
        grantId,
        estimateId,
        patch.expiresAt,
      ]);
    }
    await audit(query, estimateId, null, actorId, "share_updated", "success");
    return { ok: true as const };
  });
}

export async function revokeGrant(db: EstimateDb, actorId: string, estimateId: string, grantId: string, manager = false) {
  return db.transaction(async (query) => {
    const found = await resolve(query, actorId, estimateId);
    if ((!found || found.access.role !== "owner") && !manager) return { ok: false as const, code: "denied", error: "Only the owner can revoke access." };
    if (manager && !found) {
      const rows = await query(`select id from saved_estimates where id = $1 and org_id = ${orgSql()}`, [estimateId]);
      if (!rows[0]) return { ok: false as const, code: "denied", error: "Only the owner can revoke access." };
    }
    const removed = await query<{ grantee_type: string; grantee_id: string }>(
      `update saved_estimate_grants set revoked_at = now() where id = $1 and estimate_id = $2 and revoked_at is null returning grantee_type, grantee_id`,
      [grantId, estimateId],
    );
    if (!removed[0]) return { ok: false as const, code: "missing", error: "That grant is already revoked." };
    const teams = await query(
      `select g.id from saved_estimate_grants g
       join team_members tm on tm.team_id = g.grantee_id and tm.user_id = $2
       where g.estimate_id = $1 and g.revoked_at is null and g.grantee_type = 'team'`,
      [estimateId, removed[0].grantee_id],
    );
    await audit(query, estimateId, null, actorId, "share_revoked", "success");
    return { ok: true as const, teamAccessRemains: removed[0].grantee_type === "user" && teams.length > 0 };
  });
}

export async function listGrants(db: EstimateDb, actorId: string, estimateId: string, manager = false) {
  const found = await resolve(db.query, actorId, estimateId);
  if ((!found || found.access.role !== "owner") && !manager) return { ok: false as const, code: "denied", error: "Only the owner can review access." };
  if (manager && !found) {
    const rows = await db.query(`select id from saved_estimates where id = $1 and org_id = ${orgSql()}`, [estimateId]);
    if (!rows[0]) return { ok: false as const, code: "denied", error: "Only the owner can review access." };
  }
  const grants = await db.query(
    `select id, grantee_type, grantee_id, role, scope, pinned_version_number, can_access_url, can_download_file,
            can_view_negotiated_pricing, expires_at, revoked_at, created_at
     from saved_estimate_grants where estimate_id = $1 order by created_at`,
    [estimateId],
  );
  return { ok: true as const, grants };
}
